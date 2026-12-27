// Official catalog extracted from the existing booking form; server owns prices.
const PRICES = Object.freeze({
  "Body Massage (Rp 120.000)": 120000,
  "Pijat Ibu Hamil (Rp 200.000/jam)": 200000,
  "Facial (Rp 100.000)": 100000,
  "Face Massage + Masker (Rp 100.000)": 100000,
  "Facial + Masker (Rp 150.000)": 150000,
  "Creambath (Rp 100.000)": 100000,
  "Masker Rambut (Rp 85.000)": 85000,
  "Scrub (Rp 100.000)": 100000,
  "Kerokan (Rp 30.000)": 30000,
  "Cuci Catok (Rp 30.000)": 30000,
  "Gurah Mata (Rp 150.000)": 150000,
  "Bekam (Rp 300.000)": 300000,
  "Paket Manja: Scrub + Facial + Masker (Rp 230.000)": 230000,
  "Paket Rilex: Body Massage + Facemask (Rp 210.000)": 210000,
  "Paket Komplit: Massage + Facial + Masker + Scrub (Rp 350.000)": 350000,
  "Panggilan: Body Massage 70 Menit (Rp 175.000)": 175000,
  "Panggilan: Paket Rilex 90 Menit (Rp 275.000)": 275000,
  "Panggilan: Paket Komplit 150 Menit (Rp 375.000)": 375000
});
function servicePrice(service) { return Object.hasOwn(PRICES,service) ? PRICES[service] : null; }
module.exports = { PRICES, servicePrice };
