// ============================================================
//  Adam Tattoo Art — Loyalty App configuration
//  Change APP_URL here after you deploy (used for QR codes and
//  the printable poster). Tier targets/discounts below are the
//  DEFAULTS — the owner can change them any time in Admin.
// ============================================================
module.exports = {
  // Public URL of the deployed app, e.g. "https://adam-tattoo-loyalty.onrender.com"
  APP_URL: process.env.APP_URL || "https://YOUR-APP-URL.onrender.com",

  // Booking / studio link shown to clients.
  BOOKING_URL: "https://www.facebook.com/DanutMihai21",

  // Loyalty tiers (defaults; editable in Admin → Settings):
  //  FULL_DAY: 3 full-day stamps  -> 25% off the next tattoo
  //  T150:     4 stamps (£150+)   -> 20% off
  //  T100:     5 stamps (£100+)   -> 15% off
  TIERS: {
    FULL_DAY: { label: "Full Day", target: 3, discount: 25 },
    T150: { label: "£150+", target: 4, discount: 20 },
    T100: { label: "£100+", target: 5, discount: 15 }
  }
};
