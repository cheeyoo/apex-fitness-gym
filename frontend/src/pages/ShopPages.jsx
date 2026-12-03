import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Minus, Plus, ShoppingCart } from "lucide-react";
import {
  PageHeading,
  SectionTitle,
  ImageSlot,
  EmptyState,
  Feedback,
} from "../components/Shared";
import { getError } from "../utils/errors";
import ConfirmationDialog from "../components/ConfirmationDialog";
import { getProducts, getProduct } from "../services/api";
import { money } from "../data/figmaContent";
import { useCart } from "../context/useCart";
import { useAuth } from "../context/useAuth";
import { usePublic } from "../services/usePublic";
import PublicDataState from "../components/PublicDataState";
import { productImage } from "../data/productImage";
import "./ShopPages.css";

function availableToAdd(product, items) {
  const inCart = items.find((item) => Number(item.id) === Number(product.id));
  return Math.max(0, Math.min(100, Number(product.stock)) - (inCart?.quantity || 0));
}

function ProductCard({ product }) {
  const { addToCart, items, cartLoading, cartError } = useCart();
  const [confirm, setConfirm] = useState(false);
  const [added, setAdded] = useState(false);
  const [saving, setSaving] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();
  const inStock = Number(product.stock) > 0;
  const canAdd = availableToAdd(product, items) > 0;

  return (
    <article className="listing-card product-card">
      <Link to={`/shop/${product.id}`}>
        <ImageSlot className={/sting|monster/i.test(product.name) ? "energy-drink-image" : ""} src={productImage(product)} alt={product.name} fallback="Product image" />
      </Link>
      <div className="listing-body">
        <h3>{product.name}</h3>
        <p className="muted">{product.description || product.category_name || "Gym essentials"}</p>
        <div className="product-line">
          <strong className="plan-price">{money(product.price)}</strong>
          <span className="status-small">{inStock ? "In stock" : "Out of stock"}</span>
        </div>
        <div className="card-actions">
          <Link className="btn-outline" to={`/shop/${product.id}`}>View Product</Link>
          <button className="btn-primary" disabled={!canAdd || cartLoading || Boolean(cartError) || saving} onClick={() => user ? setConfirm(true) : navigate("/login", { state: { from: `/shop/${product.id}` } })}>
            {cartLoading ? "Loading cart…" : !inStock ? "Out of stock" : !canAdd ? "Cart limit reached" : user ? "Add to Cart" : "Sign in to add"}
          </button>
        </div>
        {added && <p role="status" className="form-success">Added to cart. <Link to="/cart">View cart</Link></p>}
        {cartError && <p className="muted small"><Link to="/cart">Retry loading your cart</Link> to add items.</p>}
      </div>
      <ConfirmationDialog
        open={confirm}
        title="ADD TO CART?"
        confirmLabel="Add to Cart"
        busy={saving}
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          if (canAdd && !cartLoading && !cartError) {
            setSaving(true);
            setAdded(await addToCart(product, 1));
            setSaving(false);
          }
          setConfirm(false);
        }}
      >
        <p>Add 1 × {product.name} for <strong>{money(product.price)}</strong>?</p>
        <Feedback error={cartError} />
      </ConfirmationDialog>
    </article>
  );
}

export function ShopPage() {
  const categoryCatalog = usePublic("/categories");
  const [products, setProducts] = useState([]);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let live = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      if (!live) return;
      setLoading(true);
      setError("");
      getProducts({ category, search, sort }, ctrl.signal)
        .then(({ data }) => {
          if (live) setProducts(Array.isArray(data) ? data : data.products || []);
        })
        .catch((err) => {
          if (live && err.code !== "ERR_CANCELED") {
            setError(getError(err));
            setProducts([]);
          }
        })
        .finally(() => {
          if (live) setLoading(false);
        });
    }, 160);
    return () => {
      live = false;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [category, search, sort, revision]);

  const categories = [
    ["All Products", ""],
    ...categoryCatalog.data.map((item) => [item.name, item.slug]),
  ];

  return (
    <main className="page-shell shop-page">
      <PageHeading center kicker="APEX SHOP" title="FUEL YOUR TRAINING." description="Premium nutrition and essentials designed for performance, recovery, and everyday fitness." />
      {categoryCatalog.error && (
        <PublicDataState error={categoryCatalog.error} reload={categoryCatalog.reload} />
      )}
      <div className="category-tabs">
        {categories.map(([label, value]) => <button key={label} className={category === value ? "active" : ""} onClick={() => setCategory(value)}>{label}</button>)}
      </div>
      <div className="filter-bar">
        <input value={search} placeholder="Search products..." aria-label="Search products" onChange={(event) => setSearch(event.target.value)} />
        <select aria-label="Sort products" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="newest">Newest</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
          <option value="name">Name A–Z</option>
        </select>
      </div>
      {loading ? <p className="muted loading">Loading products…</p> : error ? (
        <div className="apex-panel">
          <Feedback error={error} />
          <button type="button" className="btn-outline" onClick={() => setRevision((value) => value + 1)}>Try again</button>
        </div>
      ) : products.length ? (
        <div className="four-grid listing-grid shop-product-grid">{products.map((product) => <ProductCard key={product.id} product={product} />)}</div>
      ) : <EmptyState title="NO PRODUCTS FOUND" description="Try changing your category or search." />}
    </main>
  );
}

export function ProductPage() {
  const { id } = useParams();
  const [product, setProduct] = useState(null);
  const [all, setAll] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();
  const { addToCart, items, cartLoading, cartError } = useCart();

  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      setLoading(true);
      setQty(1);
      setAdded(false);
      setConfirm(false);
      Promise.all([getProduct(id), getProducts().catch(() => ({ data: [] }))])
        .then(([result, list]) => {
          if (live) {
            setProduct(result.data);
            setAll(Array.isArray(list.data) ? list.data : list.data.products || []);
            setError("");
          }
        })
        .catch((err) => { if (live) setError(getError(err)); })
        .finally(() => { if (live) setLoading(false); });
    });
    return () => { live = false; };
  }, [id, revision]);

  if (loading) return <main className="page-shell"><p className="muted loading" role="status">Loading product…</p></main>;
  if (error || !product) return <main className="page-shell"><div className="apex-panel"><EmptyState title="PRODUCT UNAVAILABLE" description={error || "Product not found."} to="/shop" label="Back to Shop" />{error && <button type="button" className="btn-outline" onClick={() => setRevision((value) => value + 1)}>Try again</button>}</div></main>;

  const available = availableToAdd(product, items);
  const quantity = Math.max(1, Math.min(qty, available));
  const related = all.filter((item) => Number(item.id) !== Number(product.id)).slice(0, 4);

  return (
    <main className="page-shell product-detail-page">
      <Link to="/shop" className="back-link"><ArrowLeft size={18} /> Back to Shop</Link>
      <section className="product-detail-grid">
        <div className="product-gallery">
          <ImageSlot className={/sting|monster/i.test(product.name) ? "energy-drink-image" : ""} key={product.id} src={productImage(product)} alt={product.name} fallback="Product image" />
        </div>
        <div className="product-description">
          <p className="eyebrow">APEX SHOP</p>
          <h1 className="display-title">{product.name}</h1>
          <p className="muted">{product.category_name || product.brand || ""}</p>
          <strong className="plan-price">{money(product.price)}</strong>
          {product.description && <p className="lead">{product.description}</p>}
          <div className="spec-list">
            <div><b>AVAILABILITY</b><span>{Number(product.stock) > 0 ? `${product.stock} in stock` : "Out of stock"}</span></div>
            <div><b>PICKUP</b><span>Free at your selected Apex branch</span></div>
            <div><b>PAYMENT</b><span>Online payment required before fulfillment</span></div>
          </div>
          <div className="purchase-actions">
            <div className="quantity-control">
              <button aria-label="Decrease quantity" disabled={quantity <= 1} onClick={() => setQty(quantity - 1)}><Minus size={17} /></button>
              <span>{quantity}</span>
              <button aria-label="Increase quantity" disabled={quantity >= available} onClick={() => setQty(quantity + 1)}><Plus size={17} /></button>
            </div>
            <button className="btn-primary" disabled={available < 1 || cartLoading || Boolean(cartError) || saving} onClick={() => user ? setConfirm(true) : navigate("/login", { state: { from: `/shop/${product.id}` } })}><ShoppingCart size={17} /> {cartLoading ? "Loading cart…" : Number(product.stock) < 1 ? "Out of stock" : !available ? "Cart limit reached" : user ? "Add to Cart" : "Sign in to add"}</button>
          </div>
          {added && <p role="status" className="form-success">Added to cart. <Link to="/cart">View your cart</Link></p>}
          {cartError && <p className="muted small"><Link to="/cart">Retry loading your cart</Link> to add items.</p>}
          <p className="muted small">Pay online at checkout, then collect at your selected branch. For purchases at the gym, buy directly at the counter.</p>
        </div>
      </section>
      {related.length > 0 && <section className="content-section">
        <SectionTitle>RELATED PRODUCTS</SectionTitle>
        <div className="four-grid">
          {related.map((item) => <Link className="related-card" key={item.id} to={`/shop/${item.id}`}><ImageSlot className={/sting|monster/i.test(item.name) ? "energy-drink-image" : ""} src={productImage(item)} alt={item.name} fallback="Product image" /><h3>{item.name}</h3><span className="red">{money(item.price)}</span></Link>)}
        </div>
      </section>}
      <ConfirmationDialog open={confirm} title="ADD TO CART?" confirmLabel="Add to Cart" busy={saving} onCancel={() => setConfirm(false)} onConfirm={async () => {
        if (available > 0 && !cartLoading && !cartError) {
          setSaving(true);
          setAdded(await addToCart(product, quantity));
          setSaving(false);
        }
        setConfirm(false);
      }}>
        <p>Add {quantity} × {product.name} for <strong>{money(Number(product.price) * quantity)}</strong>?</p>
        <Feedback error={cartError} />
      </ConfirmationDialog>
    </main>
  );
}
