import { useContext } from "react";
import { CartContext } from "./cartContextValue";

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw Error("CartProvider missing");
  return value;
}
