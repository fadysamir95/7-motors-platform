import type { TranslationKey } from '@/lib/i18n';

/** What a staff write is about: the dashboard picks an icon from it. */
export type ActivityKind = 'part' | 'order' | 'booking' | 'listing' | 'vehicle' | 'request';

/**
 * The audit log stores the route of each staff write (`PATCH /orders/:id/status`). These are the ones worth a sentence;
 * anything else is shown as the route itself on the activity page and skipped on the dashboard. One list for both.
 */
export const ACTIVITY: { test: RegExp; label: TranslationKey; kind: ActivityKind }[] = [
  { test: /^POST \/products$/, label: 'dbxActPartAdded', kind: 'part' },
  { test: /^PATCH \/products\/:id$/, label: 'dbxActPartEdited', kind: 'part' },
  { test: /^DELETE \/products\/:id$|^product\.delete$/, label: 'dbxActPartDeleted', kind: 'part' },
  { test: /^POST \/inventory\/:productId\/adjust$/, label: 'dbxActStock', kind: 'part' },
  { test: /^PATCH \/orders\/:id\/status$/, label: 'dbxActOrderStatus', kind: 'order' },
  { test: /^POST \/orders\/:id\/payment$/, label: 'dbxActOrderPayment', kind: 'order' },
  { test: /^PATCH \/orders\/:id\/shipping$/, label: 'dbxActOrderShipping', kind: 'order' },
  { test: /^POST \/bookings\/:id\/complete$/, label: 'dbxActBookingDone', kind: 'booking' },
  { test: /^PATCH \/bookings\/:id\/status$/, label: 'dbxActBookingStatus', kind: 'booking' },
  { test: /^PATCH \/marketplace\/admin\/listings\/:id\/status$/, label: 'dbxActListingStatus', kind: 'listing' },
  { test: /^PATCH \/marketplace\/admin\/listings\/:id\/extend$/, label: 'dbxActListingExtended', kind: 'listing' },
  { test: /^DELETE \/marketplace\/admin\/listings\/:id$/, label: 'dbxActListingDeleted', kind: 'listing' },
  { test: /^POST \/vehicles$/, label: 'dbxActVehicleAdded', kind: 'vehicle' },
  { test: /^PATCH \/vehicles\/:id$/, label: 'dbxActVehicleEdited', kind: 'vehicle' },
  { test: /^PATCH \/wholesale\/requests\/:id\/status$/, label: 'dbxActRequest', kind: 'request' },
];

/**
 * Other staff writes (and what a staff account does on the shop itself): a sentence for the activity page only, so the
 * dashboard feed above stays limited to the changes worth showing there. Each entry: the routes, then the sentence key.
 */
const MORE_ACTIVITY: [string[], TranslationKey][] = [
  [["POST /bookings"], 'actvABookingNew'],
  [["POST /bookings/:id/reminded"], 'actvABookingReminded'],
  [["POST /bookings/:id/maintenance-reminded"], 'actvAMaintenanceReminded'],
  [["POST /bookings/blocks", "POST /bookings/block-slot"], 'actvABlockHours'],
  [["DELETE /bookings/blocks"], 'actvAUnblockHours'],
  [["PUT /bookings/business-hours/:day"], 'actvAHours'],
  [["PUT /settings/:key"], 'actvASetting'],
  [["POST /products/import"], 'actvAImport'],
  [["POST /admin/products/images"], 'actvAPartPhoto'],
  [["POST /admin/products/branded-image"], 'actvABranded'],
  [["POST /admin/products/branded-image/preview"], 'actvABrandedPreview'],
  [["POST /categories"], 'actvACategory'],
  [["DELETE /vehicles/:id"], 'actvAVehicleDeleted'],
  [["POST /vehicles/images", "POST /vehicles/:id/image"], 'actvAVehiclePhoto'],
  [["DELETE /vehicles/:id/image"], 'actvAVehiclePhotoDeleted'],
  [["POST /wholesale/requests/:id/notes"], 'actvANote'],
  [["POST /wholesale/requests/:id/quotations"], 'actvAQuote'],
  [["PATCH /marketplace/admin/listings/:id/undo-extension"], 'actvAUndoExtend'],
  [["PATCH /notifications/:id/read"], 'actvARead'],
  [["POST /cart/session"], 'actvACartNew'],
  [["POST /cart/items", "PATCH /cart/items/:id", "DELETE /cart/items/:id", "DELETE /cart"], 'actvACart'],
  [["POST /orders/checkout"], 'actvACheckout'],
  [["POST /orders/track", "POST /bookings/track"], 'actvATrack'],
  [["POST /wholesale/requests"], 'actvAWholesale'],
  [["POST /wholesale/parts-requests"], 'actvAPartsRequest'],
  [["POST /wholesale/stock-alerts"], 'actvAStockAlert'],
  [["POST /wholesale/maintenance-contracts"], 'actvAContractRequest'],
  [["PUT /wholesale/contract-template", "DELETE /wholesale/contract-template"], 'actvAContractTemplate'],
  [["POST /bookings/manual"], 'actvAManualVisit'],
  [["PATCH /notifications/read-all"], 'actvAReadAll'],
  [["PUT /bookings/done-template", "DELETE /bookings/done-template"], 'actvADoneTemplate'],
  [["POST /wholesale/car-interest"], 'actvACarInterest'],
  [["POST /marketplace/listings"], 'actvAListingNew'],
];

/** The sentence key for an audit action: sign-ins and failed sign-ins, then the known writes; null for any other route. */
export function actionLabel(action: string): TranslationKey | null {
  if (action === 'auth.login') return 'actvLogin';
  if (action === 'auth.login_failed') return 'actvLoginFailed';
  if (action === 'auth.password_reset') return 'actvAPasswordReset';
  return ACTIVITY.find((a) => a.test.test(action))?.label ?? MORE_ACTIVITY.find(([routes]) => routes.includes(action))?.[1] ?? null;
}
