import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import db, { DATA_DIR, DEFAULT_SETTINGS, TEXT_SETTINGS } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS = path.join(DATA_DIR, 'uploads');
const CLIENT_DIST = path.join(__dirname, '..', 'client', 'dist');
// porta da API: PORT (Docker usa 3001) ou API_PORT; padrão local 3007
// (trim: no cmd, "set API_PORT=3008 && ..." deixa um espaço no final)
const PORT = Number(String(process.env.PORT || process.env.API_PORT || 3007).trim());

fs.mkdirSync(UPLOADS, { recursive: true });

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use('/uploads', express.static(UPLOADS, { maxAge: '7d' }));

// ---------- helpers ----------
const today = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const num = (v, def = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
};
const round2 = (n) => Math.round(n * 100) / 100;
const STATUSES = ['orcamento', 'fila', 'imprimindo', 'pos', 'entregue', 'cancelado', 'perdido'];
// formas de pagamento dos lançamentos
const PAYMENT_METHODS = ['pix', 'dinheiro', 'debito', 'credito_1x', 'credito_2x', 'transferencia', 'outro'];
// pedidos que entram em "a receber": não cancelados/perdidos; orçamento só se já recebeu algum pagamento
const RECEIVABLE_WHERE = `o.status NOT IN ('cancelado','perdido') AND o.client_type <> 'interno'
  AND (o.status <> 'orcamento' OR EXISTS (SELECT 1 FROM payments px WHERE px.order_id = o.id))`;
const CLIENT_TYPES = ['balcao', 'interno', 'cliente'];

const wrap = (fn) => (req, res) => {
  try {
    fn(req, res);
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message || 'Erro inesperado' });
  }
};

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = { ...DEFAULT_SETTINGS, ...TEXT_SETTINGS };
  for (const r of rows) {
    if (r.key in TEXT_SETTINGS) out[r.key] = String(r.value ?? '');
    else if (r.key in DEFAULT_SETTINGS) out[r.key] = num(r.value, DEFAULT_SETTINGS[r.key]);
  }
  return out;
}

function removeImage(filename) {
  if (!filename) return;
  const safe = path.basename(filename);
  const full = path.join(UPLOADS, safe);
  fs.promises.unlink(full).catch(() => {});
}

const ORDER_SELECT = `
  SELECT o.*, c.name AS client_name, c.phone AS client_phone,
         COALESCE((SELECT SUM(amount) FROM payments p WHERE p.order_id = o.id), 0) AS amount_paid
  FROM orders o
  LEFT JOIN clients c ON c.id = o.client_id
`;

function hydrate(o) {
  if (!o) return o;
  let calc = {};
  try { calc = JSON.parse(o.calc_json || '{}'); } catch { /* ignore */ }
  const { calc_json, ...rest } = o;
  // situação do pagamento calculada pelo que foi lançado: pendente / parcial / pago
  const amount_due = round2((Number(o.total_price) || 0) + (Number(o.shipping) || 0));
  const paid = round2(Number(o.amount_paid) || 0);
  const payment_status = paid <= 0.004 ? 'pendente' : paid + 0.004 >= amount_due ? 'pago' : 'parcial';
  return { ...rest, calc, amount_due, balance: round2(Math.max(amount_due - paid, 0)), payment_status };
}

function normalizeOrder(body) {
  const title = String(body.title || '').trim();
  if (!title) throw new Error('Informe o nome do pedido/peça.');
  const client_type = CLIENT_TYPES.includes(body.client_type) ? body.client_type : 'balcao';
  const client_id = client_type === 'cliente' && body.client_id ? num(body.client_id) : null;
  if (client_type === 'cliente' && !client_id) throw new Error('Selecione ou cadastre um cliente.');
  return {
    title,
    client_type,
    client_id,
    filament_id: body.filament_id ? num(body.filament_id) : null,
    filament_label: String(body.filament_label || ''),
    weight_g: num(body.weight_g),
    print_minutes: Math.round(num(body.print_minutes)),
    quantity: Math.max(1, Math.round(num(body.quantity, 1))),
    calc_json: JSON.stringify(body.calc || {}),
    total_price: round2(num(body.total_price)),
    // frete só faz sentido para cliente (uso interno não tem cobrança)
    shipping: client_type === 'interno' ? 0 : Math.max(0, round2(num(body.shipping))),
    quote_show_note: body.quote_show_note === false || Number(body.quote_show_note) === 0 ? 0 : 1,
    // uso interno (produção própria) não tem orçamento nem "perdido"
    status: STATUSES.includes(body.status)
      ? (client_type === 'interno' && body.status === 'orcamento' ? 'fila'
        : client_type === 'interno' && body.status === 'perdido' ? 'cancelado' : body.status)
      : (client_type === 'interno' ? 'fila' : 'orcamento'),
    lost_reason: body.status === 'perdido' ? String(body.lost_reason || '').trim().slice(0, 500) : '',
    payment_status: 'pendente', // coluna legada: a situação real é calculada pelos lançamentos
    order_date: body.order_date || today(),
    due_date: body.due_date || null,
    notes: String(body.notes || ''),
    image: body.image ? path.basename(String(body.image)) : null,
  };
}

// ---------- saúde (healthcheck do Docker) ----------
app.get('/api/health', (req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ ok: true, app: 'gestao3d' }); // 'app' identifica esta API (evita falar com outro programa na mesma porta)
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ---------- settings ----------
app.get('/api/settings', wrap((req, res) => res.json(getSettings())));

app.put('/api/settings', wrap((req, res) => {
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const data = req.body || {};
  const oldLogo = getSettings().company_logo;
  const tx = db.transaction(() => {
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (data[key] !== undefined) up.run(key, String(num(data[key], DEFAULT_SETTINGS[key])));
    }
    for (const key of Object.keys(TEXT_SETTINGS)) {
      if (data[key] === undefined) continue;
      let v = String(data[key] ?? '').trim().slice(0, 1000);
      if (key === 'company_logo') v = v ? path.basename(v) : '';
      up.run(key, v);
    }
  });
  tx();
  const s = getSettings();
  // logo trocada/removida: apaga o arquivo antigo
  if (oldLogo && oldLogo !== s.company_logo) removeImage(oldLogo);
  res.json(s);
}));

// ---------- filaments ----------
app.get('/api/filaments', wrap((req, res) => {
  res.json(db.prepare('SELECT * FROM filaments ORDER BY name COLLATE NOCASE').all());
}));

app.post('/api/filaments', wrap((req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw new Error('Informe o nome/tipo do filamento.');
  const info = db.prepare('INSERT INTO filaments (name, brand, price_kg) VALUES (?, ?, ?)')
    .run(name, String(req.body.brand || '').trim(), num(req.body.price_kg));
  res.status(201).json(db.prepare('SELECT * FROM filaments WHERE id = ?').get(info.lastInsertRowid));
}));

app.put('/api/filaments/:id', wrap((req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw new Error('Informe o nome/tipo do filamento.');
  db.prepare('UPDATE filaments SET name = ?, brand = ?, price_kg = ? WHERE id = ?')
    .run(name, String(req.body.brand || '').trim(), num(req.body.price_kg), req.params.id);
  res.json(db.prepare('SELECT * FROM filaments WHERE id = ?').get(req.params.id));
}));

app.delete('/api/filaments/:id', wrap((req, res) => {
  db.prepare('DELETE FROM filaments WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- clients ----------
app.get('/api/clients', wrap((req, res) => {
  res.json(db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM orders o WHERE o.client_id = c.id) AS orders_count
    FROM clients c ORDER BY c.name COLLATE NOCASE
  `).all());
}));

app.post('/api/clients', wrap((req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw new Error('Informe o nome do cliente.');
  const info = db.prepare('INSERT INTO clients (name, phone, notes) VALUES (?, ?, ?)')
    .run(name, String(req.body.phone || '').trim(), String(req.body.notes || '').trim());
  res.status(201).json(db.prepare('SELECT * FROM clients WHERE id = ?').get(info.lastInsertRowid));
}));

app.put('/api/clients/:id', wrap((req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw new Error('Informe o nome do cliente.');
  db.prepare('UPDATE clients SET name = ?, phone = ?, notes = ? WHERE id = ?')
    .run(name, String(req.body.phone || '').trim(), String(req.body.notes || '').trim(), req.params.id);
  res.json(db.prepare('SELECT * FROM clients WHERE id = ?').get(req.params.id));
}));

app.delete('/api/clients/:id', wrap((req, res) => {
  // pedidos do cliente viram "Balcão" para não perder histórico
  db.transaction(() => {
    db.prepare("UPDATE orders SET client_type = 'balcao', client_id = NULL WHERE client_id = ?").run(req.params.id);
    db.prepare('DELETE FROM clients WHERE id = ?').run(req.params.id);
  })();
  res.json({ ok: true });
}));

// ---------- orders ----------
app.get('/api/orders', wrap((req, res) => {
  const rows = db.prepare(`${ORDER_SELECT} ORDER BY
      CASE WHEN o.status IN ('entregue','cancelado') THEN 1 ELSE 0 END,
      COALESCE(o.due_date, '9999-12-31'), o.id DESC`).all();
  res.json(rows.map(hydrate));
}));

app.get('/api/orders/:id', wrap((req, res) => {
  const o = db.prepare(`${ORDER_SELECT} WHERE o.id = ?`).get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Pedido não encontrado' });
  res.json(hydrate(o));
}));

app.post('/api/orders', wrap((req, res) => {
  const o = normalizeOrder(req.body);
  const info = db.prepare(`
    INSERT INTO orders (title, client_type, client_id, filament_id, filament_label, weight_g, print_minutes, quantity,
      calc_json, total_price, shipping, quote_show_note, status, lost_reason, payment_status, order_date, due_date, notes, image)
    VALUES (@title, @client_type, @client_id, @filament_id, @filament_label, @weight_g, @print_minutes, @quantity,
      @calc_json, @total_price, @shipping, @quote_show_note, @status, @lost_reason, @payment_status, @order_date, @due_date, @notes, @image)
  `).run(o);
  res.status(201).json(hydrate(db.prepare(`${ORDER_SELECT} WHERE o.id = ?`).get(info.lastInsertRowid)));
}));

app.put('/api/orders/:id', wrap((req, res) => {
  const prev = db.prepare('SELECT image FROM orders WHERE id = ?').get(req.params.id);
  if (!prev) return res.status(404).json({ error: 'Pedido não encontrado' });
  const o = normalizeOrder(req.body);
  db.prepare(`
    UPDATE orders SET title=@title, client_type=@client_type, client_id=@client_id, filament_id=@filament_id,
      filament_label=@filament_label, weight_g=@weight_g, print_minutes=@print_minutes, quantity=@quantity,
      calc_json=@calc_json, total_price=@total_price, shipping=@shipping, quote_show_note=@quote_show_note, status=@status, lost_reason=@lost_reason,
      order_date=@order_date, due_date=@due_date, notes=@notes, image=@image,
      updated_at=datetime('now','localtime')
    WHERE id=@id
  `).run({ ...o, id: req.params.id });
  if (prev.image && prev.image !== o.image) removeImage(prev.image);
  res.json(hydrate(db.prepare(`${ORDER_SELECT} WHERE o.id = ?`).get(req.params.id)));
}));

// atualização rápida do status de produção direto na tabela
app.patch('/api/orders/:id', wrap((req, res) => {
  const { status, payment_status } = req.body || {};
  const cur = db.prepare('SELECT client_type FROM orders WHERE id = ?').get(req.params.id);
  if (!cur) return res.status(404).json({ error: 'Pedido não encontrado' });
  const internal = cur.client_type === 'interno';
  if (payment_status !== undefined) throw new Error('Pagamentos são registrados pelos lançamentos do pedido');
  if (internal && status === 'orcamento') throw new Error('Uso interno não tem status de orçamento');
  if (internal && status === 'perdido') throw new Error('Uso interno não pode ser marcado como perdido');
  if (status !== undefined) {
    if (!STATUSES.includes(status)) throw new Error('Status inválido');
    db.prepare("UPDATE orders SET status = ?, lost_reason = CASE WHEN ? = 'perdido' THEN lost_reason ELSE '' END, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(status, status, req.params.id);
  }
  const o = db.prepare(`${ORDER_SELECT} WHERE o.id = ?`).get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Pedido não encontrado' });
  res.json(hydrate(o));
}));

app.delete('/api/orders/:id', wrap((req, res) => {
  const prev = db.prepare('SELECT image FROM orders WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM orders WHERE id = ?').run(req.params.id);
  if (prev?.image) removeImage(prev.image);
  res.json({ ok: true });
}));

// ---------- pagamentos (lançamentos manuais) ----------
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);

function paymentInput(body) {
  const amount = round2(num(body.amount));
  if (!(amount > 0)) throw new Error('Informe um valor maior que zero.');
  const method = PAYMENT_METHODS.includes(body.method) ? body.method : 'outro';
  return { amount, method, paid_at: isoDate(body.paid_at) || today(), notes: String(body.notes || '').trim().slice(0, 300) };
}

function orderBalance(orderId, ignorePaymentId = null) {
  const o = db.prepare('SELECT client_type, total_price + shipping AS due FROM orders WHERE id = ?').get(orderId);
  if (!o) throw new Error('Pedido não encontrado');
  if (o.client_type === 'interno') throw new Error('Uso interno não tem controle de pagamento');
  const paid = db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE order_id = ? AND id IS NOT ?').get(orderId, ignorePaymentId).s;
  return round2(o.due - paid);
}

app.get('/api/orders/:id/payments', wrap((req, res) => {
  res.json(db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY paid_at, id').all(req.params.id));
}));

app.post('/api/orders/:id/payments', wrap((req, res) => {
  const p = paymentInput(req.body || {});
  const balance = orderBalance(req.params.id);
  if (p.amount > balance + 0.004) throw new Error(`Valor maior que o saldo do pedido (${balance.toFixed(2).replace('.', ',')}).`);
  const info = db.prepare('INSERT INTO payments (order_id, amount, paid_at, method, notes) VALUES (?, ?, ?, ?, ?)')
    .run(req.params.id, p.amount, p.paid_at, p.method, p.notes);
  res.status(201).json(db.prepare('SELECT * FROM payments WHERE id = ?').get(info.lastInsertRowid));
}));

app.put('/api/payments/:id', wrap((req, res) => {
  const cur = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
  if (!cur) return res.status(404).json({ error: 'Lançamento não encontrado' });
  const p = paymentInput(req.body || {});
  const balance = orderBalance(cur.order_id, cur.id);
  if (p.amount > balance + 0.004) throw new Error(`Valor maior que o saldo do pedido (${balance.toFixed(2).replace('.', ',')}).`);
  db.prepare('UPDATE payments SET amount = ?, paid_at = ?, method = ?, notes = ? WHERE id = ?')
    .run(p.amount, p.paid_at, p.method, p.notes, cur.id);
  res.json(db.prepare('SELECT * FROM payments WHERE id = ?').get(cur.id));
}));

app.delete('/api/payments/:id', wrap((req, res) => {
  db.prepare('DELETE FROM payments WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- vendas (recebimentos por período e a receber) ----------
app.get('/api/sales', wrap((req, res) => {
  const t = today();
  const from = isoDate(req.query.from) || `${t.slice(0, 7)}-01`;
  const to = isoDate(req.query.to) || t;
  const items = db.prepare(`
    SELECT p.id, p.order_id, p.amount, p.paid_at, p.method, p.notes,
           o.title AS order_title, o.client_type, c.name AS client_name
    FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN clients c ON c.id = o.client_id
    WHERE p.paid_at BETWEEN ? AND ? AND o.client_type <> 'interno'
    ORDER BY p.paid_at DESC, p.id DESC
  `).all(from, to);
  const byMethod = {};
  for (const i of items) {
    const m = i.method || ''; // lançamentos antigos não têm forma: "Não informado"
    byMethod[m] = byMethod[m] || { method: m, total: 0, count: 0 };
    byMethod[m].total = round2(byMethod[m].total + i.amount);
    byMethod[m].count += 1;
  }
  const receivables = db.prepare(`
    SELECT * FROM (
      SELECT o.id, o.title, o.status, o.due_date, o.order_date, o.client_type, c.name AS client_name,
             o.total_price + o.shipping AS amount_due,
             COALESCE((SELECT SUM(amount) FROM payments p WHERE p.order_id = o.id),0) AS amount_paid
      FROM orders o LEFT JOIN clients c ON c.id = o.client_id
      WHERE ${RECEIVABLE_WHERE}
    ) WHERE amount_due - amount_paid > 0.004
    ORDER BY COALESCE(due_date, '9999-12-31'), id
  `).all().map((r) => ({ ...r, balance: round2(r.amount_due - r.amount_paid) }));
  res.json({
    from, to,
    total: round2(items.reduce((a, i) => a + i.amount, 0)),
    count: items.length,
    orders_count: new Set(items.map((i) => i.order_id)).size,
    by_method: Object.values(byMethod).sort((a, b) => b.total - a.total),
    items,
    receivables,
    receivable_total: round2(receivables.reduce((a, r) => a + r.balance, 0)),
  });
}));

// ---------- dashboard ----------
app.get('/api/summary', wrap((req, res) => {
  const t = today();
  const month = t.slice(0, 7);
  const receivable = db.prepare(`
    SELECT COALESCE(SUM(b.balance),0) AS v, COUNT(*) AS n FROM (
      SELECT o.total_price + o.shipping - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.order_id = o.id),0) AS balance
      FROM orders o
      WHERE ${RECEIVABLE_WHERE}
    ) b WHERE b.balance > 0.004
  `).get();
  const paidMonth = db.prepare(`
    SELECT COALESCE(SUM(p.amount),0) AS v, COUNT(DISTINCT p.order_id) AS n
    FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE substr(p.paid_at,1,7) = ? AND o.status <> 'cancelado' AND o.client_type <> 'interno'
  `).get(month);
  const production = db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE status IN ('fila','imprimindo','pos')`).get();
  const late = db.prepare(`
    SELECT COUNT(*) AS n FROM orders
    WHERE due_date IS NOT NULL AND due_date < ? AND status NOT IN ('entregue','cancelado','perdido')
  `).get(t);
  res.json({
    receivable: round2(receivable.v), receivable_count: receivable.n,
    paid_month: round2(paidMonth.v), paid_month_count: paidMonth.n,
    production: production.n,
    late: late.n,
  });
}));

// ---------- upload (arquivo ou print colado) ----------
const ALLOWED = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/bmp': '.bmp' };
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (req, file, cb) => {
      const ext = ALLOWED[file.mimetype] || '.png';
      cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(ALLOWED[file.mimetype] ? null : new Error('Formato de imagem não suportado'), !!ALLOWED[file.mimetype]),
});

app.post('/api/upload', (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada' });
    res.status(201).json({ filename: req.file.filename, url: `/uploads/${req.file.filename}` });
  });
});

// imagem enviada mas descartada (pedido não salvo)
app.delete('/api/upload/:filename', wrap((req, res) => {
  const name = path.basename(req.params.filename);
  const used = db.prepare('SELECT 1 FROM orders WHERE image = ?').get(name) || getSettings().company_logo === name;
  if (!used) removeImage(name);
  res.json({ ok: true });
}));

// ---------- frontend compilado (npm start) ----------
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get(/^\/(?!api|uploads).*/, (req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
}

const server = app.listen(PORT, () => {
  console.log(`\n  API Gestão 3D rodando em http://localhost:${PORT}`);
  console.log(`  Dados em: ${DATA_DIR}`);
  if (fs.existsSync(CLIENT_DIST)) console.log(`  Interface disponível em http://localhost:${PORT}\n`);
});

// porta ocupada: avisa claramente em vez de falhar em silêncio
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  ❌ A porta ${PORT} já está em uso por outro programa (talvez outra cópia do Gestão 3D).`);
    console.error('     Feche o outro programa ou rode com outra porta:');
    console.error('       Prompt (cmd): set API_PORT=3008&& npm run dev');
    console.error('       PowerShell:   $env:API_PORT=3008; npm run dev');
    console.error('       Git Bash:     API_PORT=3008 npm run dev\n');
    process.exit(1);
  }
  throw err;
});

// desligamento limpo (docker stop): fecha conexões e o banco sem corromper o WAL
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    console.log(`\n  ${sig} recebido, encerrando...`);
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
