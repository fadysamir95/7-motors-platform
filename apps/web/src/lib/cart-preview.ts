export type CartPreviewItem = {
  productId: string;
  name: string;
  image?: string | null;
  unitPrice: number;
  /** Units added by this click. */
  added: number;
};

export const CART_PREVIEW_EVENT = 'app:cart-preview';

/** Opens the centered "added to cart" preview (rendered once by components/CartPreviewHost.tsx). */
export function showCartPreview(item: CartPreviewItem) {
  window.dispatchEvent(new CustomEvent<CartPreviewItem>(CART_PREVIEW_EVENT, { detail: item }));
}
