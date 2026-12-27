// ============================================================
// HOME SPA FAMILY — Supabase data layer (lokal + Vercel)
// Jika SUPABASE_URL + KEY tersedia -> Postgres (persisten)
// Jika tidak -> fallback bookings.json lokal (mode lama)
// ============================================================

const fs = require('fs');
const path = require('path');

const bookingsFile = path.join(__dirname, 'bookings.json');

let supabase = null;
let supabaseError = '';

function getSupabase() {
  if (supabase) return supabase;
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!url || !key) {
    supabaseError = 'SUPABASE_URL / KEY belum diisi, memakai file JSON lokal.';
    return null;
  }
  try {
    // eslint-disable-next-line global-require
    const { createClient } = require('@supabase/supabase-js');
    supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    return supabase;
  } catch (err) {
    supabaseError = 'Gagal load @supabase/supabase-js: ' + (err && err.message);
    return null;
  }
}

function isSupabaseEnabled() {
  return Boolean(getSupabase());
}

function getStorageInfo() {
  if (getSupabase()) return { storage: 'supabase' };
  return { storage: 'json-file', note: supabaseError || 'Supabase belum dikonfigurasi.' };
}

function ensureJsonFile() {
  if (!fs.existsSync(bookingsFile)) {
    fs.writeFileSync(bookingsFile, JSON.stringify([], null, 2));
  }
}

function loadJsonBookings() {
  try {
    ensureJsonFile();
    const data = fs.readFileSync(bookingsFile, 'utf8');
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('Error reading bookings:', error);
    return [];
  }
}

function saveJsonBookings(bookings) {
  try {
    fs.writeFileSync(bookingsFile, JSON.stringify(bookings, null, 2));
    return true;
  } catch (error) {
    console.error('Error saving bookings:', error);
    return false;
  }
}

function mapRowToBooking(row) {
  if (!row) return row;
  return {
    id: row.id,
    service: row.service,
    price: row.price,
    tanggal: row.tanggal,
    jam: row.jam,
    nama: row.nama,
    whatsapp: row.whatsapp,
    alamat: row.alamat,
    catatan: row.catatan || '',
    status: row.status || 'Menunggu Konfirmasi',
    createdAt: row.created_at || row.createdAt,
    updatedAt: row.updated_at || row.updatedAt
  };
}

function mapBookingToRow(booking) {
  return {
    id: booking.id,
    service: booking.service,
    price: booking.price,
    tanggal: booking.tanggal,
    jam: booking.jam,
    nama: booking.nama,
    whatsapp: booking.whatsapp,
    alamat: booking.alamat,
    catatan: booking.catatan || '',
    status: booking.status || 'Menunggu Konfirmasi',
    created_at: booking.createdAt || new Date().toISOString(),
    updated_at: booking.updatedAt || null
  };
}
async function getAllBookings() {
  const client = getSupabase();
  if (!client) return loadJsonBookings().map(mapRowToBooking);
  const { data, error } = await client
    .from('bookings')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error('Supabase getAll: ' + error.message);
  return (data || []).map(mapRowToBooking);
}

// Narrow read-only integration: only pending booking requests; no customer directory.
async function listOfficeRequests(limit = 50, offset = 0) {
  const client = getSupabase();
  if (!client) throw new Error('Persistent booking storage is unavailable');
  const { data, error } = await client.from('bookings')
    .select('id,service,price,tanggal,jam,nama,whatsapp,alamat,status,created_at')
    .eq('status','Menunggu Konfirmasi')
    .order('created_at',{ ascending:false }).order('id',{ascending:false})
    .range(offset,offset+limit);
  if (error) { const e = new Error('Pending booking lookup failed'); e.code = String(error.code || 'UNKNOWN'); throw e; }
  const rows = Array.isArray(data) ? data : [];
  return { requests: rows.slice(0,limit).map(row => ({
    id: row.id, service: row.service, price: row.price, date: row.tanggal,
    time: row.jam, name: row.nama, phone: row.whatsapp,
    address: /panggilan|home service/i.test(row.service || '') ? row.alamat : '',
    status: row.status, created_at: row.created_at
  })), more: rows.length > limit };
}

async function officeStorageDiagnostic() {
  const client = getSupabase();
  const url = (process.env.SUPABASE_URL || '').trim();
  let project = null;
  try { project = new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1] || null; } catch (_) {}
  if (!client) return {ready:false,code:'CONFIG',project};
  const { count, error } = await client.from('bookings').select('id',{head:true,count:'exact'});
  return {ready:!error,code:error?String(error.code||'UNKNOWN').replace(/[^A-Za-z0-9_]/g,'').slice(0,32):null,project,total:error?null:count};
}
async function listOfficeEvents(since,limit=50,offset=0) {
  const client=getSupabase();
  if(!client)throw new Error('Persistent booking storage is unavailable');
  const {data,error}=await client.from('bookings')
    .select('id,nama,service,price,tanggal,jam,status,created_at')
    .gte('created_at',since).order('created_at',{ascending:true}).order('id',{ascending:true}).range(offset,offset+limit);
  if(error){const e=new Error('Booking event lookup failed');e.code=String(error.code||'UNKNOWN');throw e;}
  return {events:(data||[]).slice(0,limit).map(r=>({id:r.id,name:r.nama,service:r.service,price:r.price,date:r.tanggal,time:r.jam,status:r.status,created_at:r.created_at})),more:(data||[]).length>limit};
}
async function getBookingById(id) {
  const client = getSupabase();
  if (!client) {
    return loadJsonBookings().map(mapRowToBooking).find((b) => b.id === id) || null;
  }
  const { data, error } = await client
    .from('bookings')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error('Supabase getById: ' + error.message);
  return data ? mapRowToBooking(data) : null;
}

async function createBooking(booking) {
  const client = getSupabase();
  if (!client) {
    const bookings = loadJsonBookings();
    bookings.push(booking);
    if (!saveJsonBookings(bookings)) throw new Error('Gagal menyimpan ke file JSON.');
    return booking;
  }
  const { data, error } = await client
    .from('bookings')
    .insert(mapBookingToRow(booking))
    .select()
    .single();
  if (error) throw new Error('Supabase insert: ' + error.message);
  return mapRowToBooking(data);
}

async function updateBookingStatus(id, status) {
  const client = getSupabase();
  if (!client) {
    const bookings = loadJsonBookings();
    const idx = bookings.findIndex((b) => b.id === id);
    if (idx === -1) return null;
    bookings[idx].status = status;
    bookings[idx].updatedAt = new Date().toISOString();
    if (!saveJsonBookings(bookings)) throw new Error('Gagal menyimpan ke file JSON.');
    return mapRowToBooking(bookings[idx]);
  }
  const { data, error } = await client
    .from('bookings')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .maybeSingle();
  if (error) throw new Error('Supabase update: ' + error.message);
  return data ? mapRowToBooking(data) : null;
}

async function deleteBooking(id) {
  const client = getSupabase();
  if (!client) {
    const bookings = loadJsonBookings();
    const idx = bookings.findIndex((b) => b.id === id);
    if (idx === -1) return null;
    const removed = bookings.splice(idx, 1)[0];
    if (!saveJsonBookings(bookings)) throw new Error('Gagal menyimpan ke file JSON.');
    return mapRowToBooking(removed);
  }
  const existing = await getBookingById(id);
  if (!existing) return null;
  const { error } = await client.from('bookings').delete().eq('id', id);
  if (error) throw new Error('Supabase delete: ' + error.message);
  return existing;
}

async function getStats() {
  const bookings = await getAllBookings();
  return {
    total: bookings.length,
    pending: bookings.filter((b) => b.status === 'Menunggu Konfirmasi').length,
    confirmed: bookings.filter((b) => b.status === 'Terkonfirmasi').length,
    completed: bookings.filter((b) => b.status === 'Selesai').length,
    cancelled: bookings.filter((b) => b.status === 'Dibatalkan').length,
    totalRevenue: bookings
      .filter((b) => b.status === 'Selesai')
      .reduce((sum, b) => sum + (Number(b.price) || 0), 0)
  };
}

function generateBookingId() {
  return 'BK' + Date.now() + Math.random().toString(36).slice(2, 9);
}

module.exports = {
  isSupabaseEnabled,
  getStorageInfo,
  getAllBookings,
  listOfficeRequests,
  officeStorageDiagnostic,
  listOfficeEvents,
  getBookingById,
  createBooking,
  updateBookingStatus,
  deleteBooking,
  getStats,
  generateBookingId
};
