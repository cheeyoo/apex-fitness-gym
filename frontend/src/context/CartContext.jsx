import { useEffect, useRef, useState } from "react";
import api from "../services/api";
import { useAuth } from "./useAuth";
import { CartContext } from "./cartContextValue";
import { removeLegacyValue } from "../utils/storage";

function itemPayload(items) {
  return items.map((item) => ({
    product_id: item.id,
    quantity: item.quantity,
  }));
}

export function CartProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState([]);
  const [cartError, setCartError] = useState("");
  const [cartLoading, setCartLoading] = useState(true);
  const [pendingSaves, setPendingSaves] = useState(0);
  const [reload, setReload] = useState(0);
  const activeUserId = useRef(null);
  const saveQueue = useRef(Promise.resolve());
  const itemsRef = useRef([]);
  const version = useRef(0);
  const session = useRef(0);

  function showItems(next) {
    itemsRef.current = next;
    setItems(next);
  }

  useEffect(() => {
    let active = true;
    if (authLoading) return () => {
      active = false;
    };

    queueMicrotask(() => {
      if (!active) return;
      const userId = user?.id || null;
      if (activeUserId.current !== userId) {
        activeUserId.current = userId;
        session.current += 1;
        saveQueue.current = Promise.resolve();
        setPendingSaves(0);
        version.current += 1;
        showItems([]);
      }
      const loadVersion = version.current;
      setCartLoading(true);
      setCartError("");
      removeLegacyValue("apex_cart");

      if (!user) {
        setCartLoading(false);
        return;
      }

      api
        .get("/cart")
        .then(({ data }) => {
          if (active && version.current === loadVersion) {
            showItems(Array.isArray(data.items) ? data.items : []);
            setCartError("");
          }
        })
        .catch((error) => {
          if (active) {
            setCartError(error.response?.data?.message || "Your cart is temporarily unavailable. Please try again.");
          }
        })
        .finally(() => {
          if (active) setCartLoading(false);
        });
    });
    return () => {
      active = false;
    };
  }, [authLoading, user, reload]);

  function persist(nextItems, editVersion) {
    if (!user) return Promise.resolve(false);
    const userId = user.id;
    const editSession = session.current;
    setPendingSaves((count) => count + 1);
    saveQueue.current = saveQueue.current
      .catch(() => {})
      .then(() => {
        if (activeUserId.current !== userId || session.current !== editSession) return null;
        return api.put("/cart", { items: itemPayload(nextItems) });
      })
      .then((response) => {
        if (response && activeUserId.current === userId && session.current === editSession) {
          if (version.current === editVersion)
            showItems(Array.isArray(response.data.items) ? response.data.items : nextItems);
          setCartError("");
          return true;
        }
        return false;
      })
      .catch((error) => {
        if (activeUserId.current === userId && session.current === editSession)
          setCartError(
            error.response?.data?.message || "Unable to save your cart.",
          );
        return false;
      })
      .finally(() => {
        if (activeUserId.current === userId && session.current === editSession)
          setPendingSaves((count) => Math.max(0, count - 1));
      });
    return saveQueue.current;
  }

  const replaceItems = (nextItems) => {
    if (!user || cartLoading || activeUserId.current !== user.id) return Promise.resolve(false);
    version.current += 1;
    showItems(nextItems);
    return persist(nextItems, version.current);
  };

  const addToCart = (product, quantity = 1) => {
    if (!user || cartLoading || cartError) return Promise.resolve(false);
    const qty = Math.floor(Number(quantity));
    const stock = Math.min(100, Number(product?.stock || 0));
    if (!product?.id || !Number.isFinite(qty) || !Number.isFinite(stock) || qty < 1 || stock < 1) return Promise.resolve(false);
    const current = itemsRef.current;
      const existing = current.find(
        (item) => Number(item.id) === Number(product.id),
      );
      const next = existing
        ? current.map((item) =>
            Number(item.id) === Number(product.id)
              ? {
                  ...item,
                  ...product,
                  quantity: Math.min(stock, item.quantity + qty),
                }
              : item,
          )
        : [...current, { ...product, quantity: Math.min(stock, qty) }];
    return replaceItems(next);
  };

  const updateQuantity = (id, quantity) => {
    const current = itemsRef.current;
      const next = current.map((item) =>
        Number(item.id) === Number(id)
          ? {
              ...item,
              quantity: Math.max(
                1,
                Math.min(
                  100,
                  Number(item.stock || 1),
                  Math.floor(Number(quantity) || 1),
                ),
              ),
            }
          : item,
      );
    return replaceItems(next);
  };

  const removeFromCart = (id) => {
    const current = itemsRef.current;
      const next = current.filter((item) => Number(item.id) !== Number(id));
    return replaceItems(next);
  };

  const clearCart = () => replaceItems([]);
  const cartCount = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const subtotal = items.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0),
    0,
  );

  return (
    <CartContext.Provider
      value={{
        items,
        addToCart,
        updateQuantity,
        removeFromCart,
        clearCart,
        cartCount,
        subtotal,
        cartError,
        cartLoading,
        cartSaving: pendingSaves > 0,
        retryCart: () => setReload((current) => current + 1),
      }}
    >
      {children}
    </CartContext.Provider>
  );
}
