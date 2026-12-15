// Generates poster/poster.html — a printable A5 studio poster with a QR code.
// Run: npm run poster   (after setting APP_URL in config.js or the APP_URL env var)
const fs = require("fs");
const path = require("path");
const QRCode = require("qrcode");
const config = require("./config");

(async () => {
  const qr = await QRCode.toDataURL(config.APP_URL, { width: 600, margin: 2 });
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<title>Adam Tattoo Art — Loyalty Card Poster</title>
<style>
  @page { size: A5 portrait; margin: 0; }
  * { box-sizing: border-box; margin: 0; }
  body { font-family: Georgia, serif; background: #555; display: flex; justify-content: center; padding: 20px; }
  .poster { width: 148mm; height: 210mm; background: #0d0d0f; color: #f2efe9; text-align: center; padding: 14mm 10mm; display: flex; flex-direction: column; align-items: center; }
  .brand { letter-spacing: 4px; color: #c9a45c; font-size: 20pt; font-weight: bold; }
  .sub { letter-spacing: 3px; color: #a49f94; font-size: 8.5pt; text-transform: uppercase; margin-top: 2mm; }
  h1 { font-size: 26pt; margin: 8mm 0 3mm; color: #e6c87e; }
  p.lead { font-size: 12.5pt; line-height: 1.5; color: #ddd8cd; }
  .qr { background: #fff; padding: 4mm; border-radius: 4mm; margin: 7mm 0 3mm; }
  .qr img { width: 52mm; height: 52mm; display: block; }
  .scan { font-size: 13pt; color: #e6c87e; letter-spacing: 1px; }
  .tiers { text-align: left; font-size: 11.5pt; line-height: 1.9; margin-top: 6mm; color: #ddd8cd; }
  .tiers b { color: #e6c87e; }
  .foot { margin-top: auto; font-size: 9pt; color: #a49f94; letter-spacing: 1px; }
  @media print { body { background: none; padding: 0; } }
</style></head>
<body><div class="poster">
  <div class="brand">ADAM TATTOO ART</div>
  <div class="sub">Peterborough</div>
  <h1>Your ink.<br>Your rewards.</h1>
  <p class="lead">Join our free loyalty card and collect a stamp<br>after every tattoo.</p>
  <div class="qr"><img src="${qr}" alt="QR code to the loyalty app"></div>
  <div class="scan">SCAN TO GET YOUR CARD</div>
  <div class="tiers">
    ✦ <b>3 full-day sessions</b> → 25% off your next tattoo<br>
    ✦ <b>4 tattoos £150+</b> → 20% off<br>
    ✦ <b>5 tattoos £100+</b> → 15% off
  </div>
  <div class="foot">Add it to your home screen · Show your card in the studio<br>Adam Tattoo Art · Peterborough · Mon–Fri 11:00–17:00</div>
</div></body></html>`;
  const out = path.join(__dirname, "poster", "poster.html");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  console.log("Poster written to", out, "→ QR points to", config.APP_URL);
})();
