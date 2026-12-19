import { useEffect, useRef, useState } from 'react';
import { Check, Pencil, Plus, Save, Settings2, Disc3, Trash2, X, Zap, BadgePercent, FileText } from 'lucide-react';
import { api } from '../lib/api';
import { money, parseNum } from '../lib/format';
import { useData } from '../lib/store';
import { Field, ImageLightbox, NumInput, useToast } from '../components/ui';
import ImageField from '../components/ImageField';

const toStr = (v) => String(v ?? '').replace('.', ',');
// configurações de texto (não passam pela conversão numérica)
const TEXT_KEYS = ['company_name', 'company_phone', 'company_site', 'company_logo', 'quote_note'];

function FilamentRow({ f, onSaved, onDelete }) {
  const [edit, setEdit] = useState(!f.id);
  const [v, setV] = useState({ name: f.name || '', brand: f.brand || '', price_kg: toStr(f.price_kg ?? '') });
  const toast = useToast();

  const save = async () => {
    if (!v.name.trim()) return toast('Informe o tipo do filamento', 'error');
    try {
      const body = { ...v, price_kg: parseNum(v.price_kg) };
      if (f.id) await api.put(`/api/filaments/${f.id}`, body);
      else await api.post('/api/filaments', body);
      setEdit(false);
      onSaved();
      toast('Filamento salvo');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (!edit) {
    return (
      <tr className="border-b border-zinc-800/80">
        <td className="px-3 py-2.5 font-bold text-white">
          {f.name}
          {f.brand && <div className="text-xs font-normal text-zinc-400 sm:hidden">{f.brand}</div>}
        </td>
        <td className="hidden px-3 py-2.5 text-zinc-400 sm:table-cell">{f.brand || '—'}</td>
        <td className="px-3 py-2.5 text-right font-mono font-bold text-amber-300">{money(f.price_kg)}</td>
        <td className="whitespace-nowrap px-3 py-2.5 text-right">
          <button className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-amber-300" onClick={() => setEdit(true)} title="Editar"><Pencil size={16} /></button>
          <button className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400" onClick={() => onDelete(f)} title="Excluir"><Trash2 size={16} /></button>
        </td>
      </tr>
    );
  }
  const onKey = (e) => e.key === 'Enter' && save();
  return (
    <tr className="border-b border-zinc-800/80 bg-amber-400/5">
      <td className="space-y-2 px-2 py-2">
        <input className="input" placeholder="PLA, PETG, ABS, TPU…" value={v.name} autoFocus onKeyDown={onKey} onChange={(e) => setV({ ...v, name: e.target.value })} />
        <input className="input sm:hidden" placeholder="Cor / marca" value={v.brand} onKeyDown={onKey} onChange={(e) => setV({ ...v, brand: e.target.value })} />
      </td>
      <td className="hidden px-2 py-2 sm:table-cell"><input className="input" placeholder="Cor / marca" value={v.brand} onKeyDown={onKey} onChange={(e) => setV({ ...v, brand: e.target.value })} /></td>
      <td className="px-2 py-2"><NumInput prefix="R$" value={v.price_kg} onKeyDown={onKey} onChange={(x) => setV({ ...v, price_kg: x })} /></td>
      <td className="whitespace-nowrap px-2 py-2 text-right">
        <button className="rounded-lg p-1.5 text-emerald-300 hover:bg-zinc-800" onClick={save} title="Salvar"><Check size={18} /></button>
        <button className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800" onClick={() => (f.id ? setEdit(false) : onDelete(null))} title="Cancelar"><X size={18} /></button>
      </td>
    </tr>
  );
}

const FIELDS = {
  energy: [
    { key: 'energy_kwh', label: 'Tarifa de energia', prefix: 'R$', suffix: '/kWh', hint: 'Veja na conta de luz (com impostos)' },
    { key: 'printer_watts', label: 'Consumo médio da impressora', suffix: 'W', hint: 'Bambu A1 ~ 95W, P1S ~ 130W, Ender ~ 150W' },
    { key: 'machine_hour', label: 'Depreciação / manutenção', prefix: 'R$', suffix: '/h', hint: 'Bicos, correias, peças e desgaste' },
    { key: 'labor_hour', label: 'Valor da sua hora de trabalho', prefix: 'R$', suffix: '/h', hint: 'Usado quando a mão de obra é informada em tempo' },
  ],
  pricing: [
    { key: 'failure_pct', label: 'Taxa padrão de falha / perda', suffix: '%', hint: 'Impressões perdidas, purga, suportes' },
    { key: 'profit_pct', label: 'Margem de lucro padrão', suffix: '%', hint: '100% = dobro do custo' },
    { key: 'fee_pct', label: 'Taxa embutida no preço (marketplace)', suffix: '%', hint: 'Entra no preço sugerido. Ex.: Shopee ~ 20%' },
    { key: 'deposit_pct', label: 'Percentual do sinal', suffix: '%', hint: 'Valor considerado recebido em “Sinal”' },
  ],
};

export default function SettingsPage() {
  const { settings, setSettings, filaments, reloadFilaments } = useData();
  const toast = useToast();
  const [form, setForm] = useState({});
  const [adding, setAdding] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [zoom, setZoom] = useState(null);
  const logoUploads = useRef(new Set());

  useEffect(() => {
    if (settings) {
      setForm(Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, TEXT_KEYS.includes(k) ? (v ?? '') : toStr(v)])));
    }
  }, [settings]);

  const setField = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setDirty(true); };

  const saveSettings = async () => {
    try {
      const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, TEXT_KEYS.includes(k) ? v : parseNum(v)]));
      const s = await api.put('/api/settings', body);
      setSettings(s);
      setDirty(false);
      // logos enviadas e descartadas antes de salvar
      for (const f of logoUploads.current) if (f !== s.company_logo) api.del(`/api/upload/${f}`).catch(() => {});
      logoUploads.current = new Set();
      toast('Configurações salvas');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const deleteFilament = async (f) => {
    if (!f) return setAdding(false);
    try {
      await api.del(`/api/filaments/${f.id}`);
      await reloadFilaments();
      toast('Filamento removido');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const renderFields = (list) =>
    list.map((f) => (
      <Field key={f.key} label={f.label} hint={f.hint}>
        <NumInput prefix={f.prefix} suffix={f.suffix} value={form[f.key]} onChange={(v) => setField(f.key, v)} />
      </Field>
    ));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-black text-white sm:text-2xl"><Settings2 className="text-amber-400" /> Configurações e custos base</h1>
          <p className="text-sm text-zinc-400">Estes valores alimentam a calculadora automaticamente.</p>
        </div>
      </div>

      {/* filamentos */}
      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <h2 className="flex items-center gap-2 font-bold text-white"><Disc3 size={18} className="text-sky-400" /> Filamentos</h2>
          <button className="btn btn-ghost py-1.5" onClick={() => setAdding(true)} disabled={adding}><Plus size={16} /> Adicionar</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs font-bold uppercase tracking-wide text-zinc-500">
              <tr className="border-b border-zinc-800">
                <th className="px-3 py-2">Nome / Tipo</th>
                <th className="hidden px-3 py-2 sm:table-cell">Cor / Marca</th>
                <th className="w-36 px-3 py-2 text-right sm:w-44">Preço/kg</th>
                <th className="w-20 px-3 py-2 sm:w-24"></th>
              </tr>
            </thead>
            <tbody>
              {filaments.map((f) => <FilamentRow key={f.id} f={f} onSaved={reloadFilaments} onDelete={deleteFilament} />)}
              {adding && <FilamentRow f={{}} onSaved={() => { setAdding(false); reloadFilaments(); }} onDelete={deleteFilament} />}
            </tbody>
          </table>
          {!filaments.length && !adding && <div className="p-6 text-center text-zinc-500">Nenhum filamento cadastrado.</div>}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-4 flex items-center gap-2 font-bold text-white"><Zap size={18} className="text-yellow-400" /> Energia e máquina</h2>
          <div className="grid gap-4 sm:grid-cols-2">{renderFields(FIELDS.energy)}</div>
        </section>
        <section className="card p-4">
          <h2 className="mb-4 flex items-center gap-2 font-bold text-white"><BadgePercent size={18} className="text-emerald-400" /> Regras de precificação</h2>
          <div className="grid gap-4 sm:grid-cols-2">{renderFields(FIELDS.pricing)}</div>
        </section>
      </div>

      {/* orçamento para o cliente: marca, contato e pagamento */}
      <section className="card p-4">
        <h2 className="mb-1 flex items-center gap-2 font-bold text-white"><FileText size={18} className="text-amber-400" /> Orçamento para o cliente</h2>
        <p className="mb-4 text-sm text-zinc-400">Aparece no orçamento gerado a partir de cada pedido.</p>
        <div className="grid gap-5 md:grid-cols-[240px_1fr]">
          <div>
            <span className="label">Logomarca</span>
            <ImageField
              image={form.company_logo || null}
              onChange={(f) => setField('company_logo', f || '')}
              onUploaded={(f) => logoUploads.current.add(f)}
              onZoom={setZoom}
            />
            <span className="mt-1 block text-xs text-zinc-500">PNG com fundo transparente fica melhor.</span>
          </div>
          <div className="grid content-start gap-4 sm:grid-cols-2">
            <Field label="Nome da empresa" className="sm:col-span-2">
              <input className="input" placeholder="Ex.: Studio 3D Maker" value={form.company_name || ''} onChange={(e) => setField('company_name', e.target.value)} />
            </Field>
            <Field label="WhatsApp / Telefone">
              <input className="input" placeholder="(11) 99999-9999" value={form.company_phone || ''} onChange={(e) => setField('company_phone', e.target.value)} />
            </Field>
            <Field label="Instagram / site / e-mail">
              <input className="input" placeholder="@seuperfil" value={form.company_site || ''} onChange={(e) => setField('company_site', e.target.value)} />
            </Field>
            <Field label="Taxa do cartão — crédito 1x" hint="Valor no cartão = à vista ÷ (1 − taxa), para você receber o mesmo">
              <NumInput suffix="%" value={form.card_fee_pct} onChange={(v) => setField('card_fee_pct', v)} />
            </Field>
            <Field label="Taxa do cartão — parcelado 2x" hint="Taxa total da maquininha para vender em 2 parcelas">
              <NumInput suffix="%" value={form.card_fee_2x_pct} onChange={(v) => setField('card_fee_2x_pct', v)} />
            </Field>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-700 bg-zinc-950 p-3 sm:col-span-2">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-amber-400"
                checked={String(form.quote_show_fee_details ?? '1') !== '0'}
                onChange={(e) => setField('quote_show_fee_details', e.target.checked ? '1' : '0')}
              />
              <span>
                <span className="block text-sm font-semibold text-zinc-100">Mostrar formas de pagamento e taxas do cartão no orçamento</span>
                <span className="block text-xs text-zinc-500">
                  Marcado: mostra à vista, cartão 1x e cartão 2x, com o percentual das taxas e o total do parcelado.
                  Desmarcado: o orçamento mostra apenas o valor total.
                </span>
              </span>
            </label>
            <Field label="Validade do orçamento">
              <NumInput suffix="dias" value={form.quote_validity_days} onChange={(v) => setField('quote_validity_days', v)} />
            </Field>
            <Field label="Observação no rodapé do orçamento" className="sm:col-span-2">
              <textarea className="input" rows={2} value={form.quote_note || ''} onChange={(e) => setField('quote_note', e.target.value)} />
            </Field>
          </div>
        </div>
      </section>
      <ImageLightbox src={zoom} onClose={() => setZoom(null)} />

      <div className={`sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] flex justify-end md:bottom-4 transition ${dirty ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        <button className="btn btn-primary w-full px-6 py-3 text-base shadow-2xl shadow-amber-500/20 md:w-auto" onClick={saveSettings}>
          <Save size={18} /> Salvar configurações
        </button>
      </div>
    </div>
  );
}
