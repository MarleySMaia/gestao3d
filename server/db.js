import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DATA_DIR permite guardar banco + imagens num volume (Docker). Padrão: pasta server/
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : __dirname;
fs.mkdirSync(DATA_DIR, { recursive: true });
export const DB_PATH = path.join(DATA_DIR, 'database.sqlite');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS filaments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  brand      TEXT DEFAULT '',
  price_kg   REAL NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS clients (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  phone      TEXT DEFAULT '',
  notes      TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS orders (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  title          TEXT NOT NULL,
  client_type    TEXT NOT NULL DEFAULT 'balcao',  -- balcao | interno | cliente
  client_id      INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  filament_id    INTEGER REFERENCES filaments(id) ON DELETE SET NULL,
  filament_label TEXT DEFAULT '',
  weight_g       REAL DEFAULT 0,
  print_minutes  INTEGER DEFAULT 0,
  quantity       INTEGER DEFAULT 1,
  calc_json      TEXT DEFAULT '{}',
  total_price    REAL NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'orcamento',
  payment_status TEXT NOT NULL DEFAULT 'pendente', -- pendente | sinal | pago
  order_date     TEXT NOT NULL,
  due_date       TEXT,
  notes          TEXT DEFAULT '',
  image          TEXT,
  created_at     TEXT DEFAULT (datetime('now','localtime')),
  updated_at     TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS payments (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  amount   REAL NOT NULL,
  paid_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
`);

// ---------- migrações (bancos já existentes) ----------
const orderCols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
if (!orderCols.includes('shipping')) {
  // frete cobrado do cliente; o valor a pagar = total_price + shipping
  db.exec('ALTER TABLE orders ADD COLUMN shipping REAL NOT NULL DEFAULT 0');
}
if (!orderCols.includes('lost_reason')) {
  // motivo quando um orçamento é marcado como "perdido" (não aprovado)
  db.exec("ALTER TABLE orders ADD COLUMN lost_reason TEXT NOT NULL DEFAULT ''");
}
const payCols = db.prepare('PRAGMA table_info(payments)').all().map((c) => c.name);
if (!payCols.includes('method')) {
  // forma de pagamento de cada lançamento (pix, dinheiro, debito, credito_1x, ...)
  db.exec("ALTER TABLE payments ADD COLUMN method TEXT NOT NULL DEFAULT ''");
}
if (!payCols.includes('notes')) {
  db.exec("ALTER TABLE payments ADD COLUMN notes TEXT NOT NULL DEFAULT ''");
}
if (!orderCols.includes('quote_show_note')) {
  // 1 = o orçamento deste pedido exibe as observações do pedido (campo notes); 0 = oculta
  db.exec('ALTER TABLE orders ADD COLUMN quote_show_note INTEGER NOT NULL DEFAULT 1');
}

export const DEFAULT_SETTINGS = {
  energy_kwh: 0.95,          // R$/kWh
  printer_watts: 150,        // W
  machine_hour: 1.5,         // R$/h depreciação/manutenção
  failure_pct: 10,           // %
  profit_pct: 100,           // %
  fee_pct: 0,                // % maquininha/marketplace
  labor_hour: 20,            // R$/h mão de obra (quando informada em tempo)
  deposit_pct: 50,           // % do sinal
  card_fee_pct: 5,           // % taxa da maquininha no crédito 1x (orçamento)
  card_fee_2x_pct: 7,        // % taxa da maquininha no crédito parcelado em 2x (orçamento)
  quote_show_fee_details: 1, // 1 = mostra no orçamento o % da taxa e o total do 2x; 0 = oculta
  quote_validity_days: 7,    // validade do orçamento (dias)
};

// configurações de texto (empresa / orçamento)
export const TEXT_SETTINGS = {
  company_name: '',
  company_phone: '',
  company_site: '',          // Instagram, site ou e-mail
  company_logo: '',          // arquivo em uploads/
  quote_note: 'Valores sujeitos a alteração após a validade. Prazo de produção combinado na confirmação do pedido.',
};

const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insertSetting.run(k, String(v));
for (const [k, v] of Object.entries(TEXT_SETTINGS)) insertSetting.run(k, String(v));

const filamentCount = db.prepare('SELECT COUNT(*) AS n FROM filaments').get().n;
if (filamentCount === 0) {
  const ins = db.prepare('INSERT INTO filaments (name, brand, price_kg) VALUES (?, ?, ?)');
  ins.run('PLA', '', 110);
  ins.run('PETG', '', 130);
}

export default db;
