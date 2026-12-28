import { useMemo } from 'react';
import { CheckCheck, Clock, Package, Percent, Wrench, Zap, Cog, Weight, Layers, RotateCcw, Box, LayoutGrid, Equal, Plus, Trash2 } from 'lucide-react';
import { calculate, emptyLine, getLines, switchInputMode } from '../lib/calc';
import { money, number } from '../lib/format';
import { useData } from '../lib/store';
import { Field, NumInput, Segmented } from './ui';

/** horas decimais -> "4h 30min", "11min 44s" */
function fmtTime(hours) {
  const totalSec = Math.round((hours || 0) * 3600);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h) return `${h}h ${String(m).padStart(2, '0')}min`;
  if (m) return s ? `${m}min ${String(s).padStart(2, '0')}s` : `${m}min`;
  return `${s}s`;
}

/** caixa de preço (por peça / total) com custo e lucro */
function PriceBox({ title, value, cost, profit, highlight }) {
  return (
    <div className={`min-w-0 rounded-lg p-2.5 ${highlight ? 'border border-amber-400/60 bg-amber-400/15' : 'border border-zinc-700/70 bg-zinc-950/40'}`}>
      <div className={`truncate text-[11px] font-bold uppercase tracking-wide ${highlight ? 'text-amber-300' : 'text-zinc-400'}`}>{title}</div>
      <div className={`truncate font-mono font-black tabular-nums ${highlight ? 'text-2xl text-amber-300 sm:text-3xl' : 'text-xl text-white sm:text-2xl'}`}>
        {money(value)}
      </div>
      <div className="mt-1 space-y-0.5 text-[11px] text-zinc-400">
        <div className="flex justify-between gap-1"><span>Custo</span><b className="text-zinc-200">{money(cost)}</b></div>
        <div className="flex justify-between gap-1"><span>Lucro</span><b className="text-emerald-300">{money(profit)}</b></div>
      </div>
    </div>
  );
}

/** lista de filamentos do projeto: cada linha com filamento, gramas e tempo */
function FilamentLines({ value, onChange, filaments, r }) {
  const lines = getLines(value, filaments[0]?.id);
  const placa = r.inputMode === 'placa';
  const update = (i, patch) => {
    const { filament_id, weight_g, hours, minutes, ...rest } = value; // remove campos antigos
    onChange({ ...rest, filament_lines: lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  };
  const add = () => {
    const { filament_id, weight_g, hours, minutes, ...rest } = value;
    onChange({ ...rest, filament_lines: [...lines, emptyLine(filaments[0]?.id ?? '')] });
  };
  const remove = (i) => onChange({ ...value, filament_lines: lines.filter((_, j) => j !== i) });

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="label mb-0 truncate">Filamentos {placa ? '(totais da placa)' : '(de 1 peça)'}</span>
        <button type="button" onClick={add} className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-bold text-amber-300 hover:bg-amber-400/10">
          <Plus size={13} /> Adicionar<span className="hidden sm:inline"> filamento</span>
        </button>
      </div>

      <div className="space-y-2.5">
        {lines.map((l, i) => (
          <div key={i} className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2">
            <div className="flex items-center gap-1.5">
              {lines.length > 1 && <span className="w-4 shrink-0 text-center font-mono text-xs text-zinc-500">{i + 1}</span>}
              <select className="input" value={l.filament_id ?? ''} onChange={(e) => update(i, { filament_id: e.target.value })}>
                <option value="">— selecione o filamento —</option>
                {filaments.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}{f.brand ? ` · ${f.brand}` : ''} — {money(f.price_kg)}/kg</option>
                ))}
              </select>
              {lines.length > 1 && (
                <button type="button" onClick={() => remove(i)} title="Remover filamento"
                  className="shrink-0 rounded-lg p-2 text-zinc-500 hover:bg-zinc-800 hover:text-red-400">
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            <div className={`grid grid-cols-2 gap-1.5 sm:grid-cols-3 ${lines.length > 1 ? 'pl-5.5' : ''}`}>
              <NumInput value={l.weight_g} onChange={(v) => update(i, { weight_g: v })} suffix="g" placeholder="0" className="col-span-2 sm:col-span-1" />
              <NumInput value={l.hours} onChange={(v) => update(i, { hours: v })} suffix="h" placeholder="0" />
              <NumInput value={l.minutes} onChange={(v) => update(i, { minutes: v })} suffix="min" placeholder="0" />
            </div>
          </div>
        ))}
      </div>

      {lines.length > 1 && (
        <div className="mt-2 flex items-center justify-between border-t border-zinc-800 pt-2 text-sm">
          <span className="font-semibold text-zinc-300">Total {placa ? 'da placa' : 'da peça'}</span>
          <span className="font-mono font-bold text-white">{number(r.informedWeight, 2)} g · {fmtTime(r.informedHours)}</span>
        </div>
      )}
    </div>
  );
}

/** escolhe se o valor vale para cada peça ou para o pedido todo */
function ScopeToggle({ value, onChange }) {
  return (
    <Segmented
      nowrap
      className="shrink-0 basis-full items-stretch sm:basis-auto [&>button]:flex-1"
      value={value === 'pedido' ? 'pedido' : 'peca'}
      onChange={onChange}
      options={[{ value: 'peca', label: 'Por peça' }, { value: 'pedido', label: 'Pedido todo' }]}
    />
  );
}

/** linha de custo adicional: título (+ ação opcional), valor + escopo lado a lado, dica embaixo */
function CostLine({ icon, title, action, children, hint }) {
  return (
    <div>
      <div className="mb-1.5 flex min-h-6 items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-zinc-200">{icon}{title}</span>
        {action}
      </div>
      <div className="flex flex-wrap items-stretch gap-2">{children}</div>
      {hint}
    </div>
  );
}

/** explica, com números, como o valor entra no cálculo */
function ScopeHint({ scope, informed, qty, fallback }) {
  let text = fallback;
  if (informed > 0 && qty > 1) {
    text = scope === 'pedido'
      ? `${money(informed)} uma vez só → ${money(informed / qty)} por peça`
      : `${money(informed)} × ${qty} peças = ${money(informed * qty)}`;
  }
  return <span className="mt-1 block text-xs text-zinc-500">{text}</span>;
}

function Row({ icon, label, formula, value, strong, accent }) {
  return (
    <div className={`flex items-start justify-between gap-3 py-2 ${strong ? '' : 'border-b border-zinc-800/80'}`}>
      <div className="min-w-0">
        <div className={`flex items-center gap-2 ${strong ? 'font-bold text-white' : 'text-zinc-200'}`}>
          {icon}
          {label}
        </div>
        {formula && <div className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">{formula}</div>}
      </div>
      <div className={`whitespace-nowrap font-mono tabular-nums ${accent || (strong ? 'font-bold text-white' : 'text-zinc-100')}`}>
        {value}
      </div>
    </div>
  );
}

/**
 * Calculadora de custo/preço.
 * value: estado dos campos; onChange(novoEstado); onApply(resultado) opcional
 */
export default function Calculator({ value, onChange, onApply, applyLabel = 'Aplicar valor ao pedido' }) {
  const { settings, filaments } = useData();
  const r = useMemo(() => calculate(value, settings || {}, filaments), [value, settings, filaments]);
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  const s = settings || {};

  const resetPcts = () =>
    onChange({ ...value, failure_pct: s.failure_pct, profit_pct: s.profit_pct, fee_pct: s.fee_pct });

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.05fr]">
      {/* ENTRADAS */}
      <div className="space-y-4">
        {/* como os dados serão informados */}
        <div>
          <span className="label">Como vai informar peso e tempo?</span>
          <Segmented
            nowrap
            className="w-full [&>button]:flex-1"
            value={r.inputMode}
            onChange={(mode) => onChange(switchInputMode(value, mode))}
            options={[
              { value: 'peca', label: 'Por peça', icon: <Box size={15} /> },
              { value: 'placa', label: 'Placa inteira (fatiador)', icon: <LayoutGrid size={15} /> },
            ]}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <FilamentLines value={value} onChange={onChange} filaments={filaments} r={r} />
          </div>
          {r.inputMode === 'placa' ? (
            <>
              <Field label="Peças na placa" className="col-span-1">
                <NumInput value={value.plate_pieces} onChange={set('plate_pieces')} suffix="un" placeholder="1" />
              </Field>
              <Field label="Imprimir a placa" className="col-span-1">
                <NumInput value={value.plate_runs} onChange={set('plate_runs')} suffix="vez(es)" placeholder="1" />
              </Field>
            </>
          ) : (
            <Field label="Quantidade de peças" className="col-span-2 sm:col-span-1">
              <NumInput value={value.quantity} onChange={set('quantity')} suffix="un" placeholder="1" />
            </Field>
          )}
        </div>

        {/* resultado da divisão da placa */}
        {r.inputMode === 'placa' && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2.5 text-sm">
            <span className="flex items-center gap-1.5 font-bold text-sky-300"><Equal size={15} /> Por peça:</span>
            <span className="font-mono font-bold text-white">{number(r.weight, 2)} g</span>
            <span className="font-mono font-bold text-white">{fmtTime(r.hours)}</span>
            <span className="text-zinc-400">
              • total do pedido: <b className="text-white">{r.qty} peça{r.qty > 1 ? 's' : ''}</b>
              {r.plateRuns > 1 && <> ({r.platePieces} × {r.plateRuns} placas)</>}
            </span>
          </div>
        )}

        {/* custos adicionais: cada um diz se vale por peça ou para o pedido todo */}
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <span className="label mb-0">Custos adicionais</span>

          <CostLine
            icon={<Package size={15} className="text-pink-400" />}
            title="Extras"
            hint={<ScopeHint scope={r.extrasScope} informed={r.extrasInformed} qty={r.qty}
              fallback="Argolas, ímãs, parafusos, tinta, embalagem…" />}
          >
            <NumInput value={value.extras} onChange={set('extras')} prefix="R$" placeholder="0,00" className="min-w-32 flex-1" />
            <ScopeToggle value={value.extras_scope} onChange={set('extras_scope')} />
          </CostLine>

          <CostLine
            icon={<Wrench size={15} className="text-orange-400" />}
            title="Mão de obra / pós"
            action={
              <Segmented
                size="sm"
                nowrap
                value={value.labor_mode || 'valor'}
                onChange={set('labor_mode')}
                options={[{ value: 'valor', label: 'em R$' }, { value: 'tempo', label: 'em minutos' }]}
              />
            }
            hint={<ScopeHint scope={r.laborScope} informed={r.laborInformed} qty={r.qty}
              fallback={value.labor_mode === 'tempo' ? `a ${money(s.labor_hour)}/h (Configurações)` : 'Lixar, pintar, montar, remover suporte…'} />}
          >
            {value.labor_mode === 'tempo' ? (
              <NumInput value={value.labor_minutes} onChange={set('labor_minutes')} suffix="min" placeholder="0" className="min-w-32 flex-1" />
            ) : (
              <NumInput value={value.labor_value} onChange={set('labor_value')} prefix="R$" placeholder="0,00" className="min-w-32 flex-1" />
            )}
            <ScopeToggle value={value.labor_scope} onChange={set('labor_scope')} />
          </CostLine>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="label mb-0">Percentuais deste cálculo</span>
            <button type="button" onClick={resetPcts} className="flex items-center gap-1 text-xs text-zinc-400 hover:text-amber-300">
              <RotateCcw size={12} /> padrão
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Falha">
              <NumInput value={value.failure_pct} onChange={set('failure_pct')} suffix="%" />
            </Field>
            <Field label="Lucro">
              <NumInput value={value.profit_pct} onChange={set('profit_pct')} suffix="%" />
            </Field>
            <Field label="Taxa">
              <NumInput value={value.fee_pct} onChange={set('fee_pct')} suffix="%" />
            </Field>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[50, 100, 150, 200, 300].map((p) => (
              <button key={p} type="button" onClick={() => set('profit_pct')(p)}
                className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                  Number(value.profit_pct) === p ? 'border-amber-400 bg-amber-400/15 text-amber-300' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'
                }`}>
                lucro {p}%
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* RESUMO */}
      <div className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-950 p-4">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Resumo por peça</div>
        <div className="text-sm">
          <Row icon={<Weight size={15} className="text-sky-400" />} label="Material"
            formula={r.lines.length > 1
              ? `${r.lines.length} filamentos · ${number(r.weight)} g por peça`
              : `${money(r.priceKg)}/kg ÷ 1000 × ${number(r.weight)} g`}
            value={money(r.material)} />
          {r.lines.length > 1 && (
            <div className="-mt-1 border-b border-zinc-800/80 pb-1.5 pl-6">
              {r.lines.map((l, i) => (
                <div key={i} className="flex justify-between font-mono text-[11px] text-zinc-500">
                  <span className="truncate">{l.filament?.name || '—'}{l.filament?.brand ? ` ${l.filament.brand}` : ''} · {number(l.weight / (r.inputMode === 'placa' ? r.platePieces : 1))} g</span>
                  <span>{money(l.material / (r.inputMode === 'placa' ? r.platePieces : 1))}</span>
                </div>
              ))}
            </div>
          )}
          <Row icon={<Zap size={15} className="text-yellow-400" />} label="Energia"
            formula={`${number(s.printer_watts)} W ÷ 1000 × ${number(r.hours)} h × ${money(s.energy_kwh)}/kWh`} value={money(r.energy)} />
          <Row icon={<Cog size={15} className="text-zinc-400" />} label="Depreciação / manutenção"
            formula={`${number(r.hours)} h × ${money(s.machine_hour)}/h`} value={money(r.depreciation)} />
          <Row icon={<Package size={15} className="text-pink-400" />} label="Extras"
            formula={r.extrasScope === 'pedido' && r.extrasInformed ? `${money(r.extrasInformed)} do pedido ÷ ${r.qty} peças` : null}
            value={money(r.extras)} />
          <Row icon={<Wrench size={15} className="text-orange-400" />} label="Mão de obra"
            formula={r.laborScope === 'pedido' && r.laborInformed ? `${money(r.laborInformed)} do pedido ÷ ${r.qty} peças` : null}
            value={money(r.labor)} />
          <Row label="Custo base" value={money(r.base)} strong />
          <Row icon={<Layers size={15} className="text-red-400" />} label={`+ Margem de falha (${number(value.failure_pct)}%)`}
            formula="custo base × (1 + % falha)" value={money(r.failureAmount)} />
          <Row label="Custo com falha" value={money(r.withFailure)} strong />
          <Row icon={<Percent size={15} className="text-emerald-400" />} label={`+ Lucro (${number(value.profit_pct)}%)`}
            value={money(r.profitAmount)} accent="text-emerald-300" />
          {Number(value.fee_pct) > 0 && (
            <Row icon={<Percent size={15} className="text-violet-400" />} label={`+ Taxa maquininha (${number(value.fee_pct)}%)`}
              formula="÷ (1 − % taxa)" value={money(r.feeAmount)} />
          )}
        </div>

        <div className="mt-auto pt-4">
          <div className="rounded-xl border-2 border-amber-400/70 bg-amber-400/10 p-4">
            <div className="text-xs font-bold uppercase tracking-wide text-amber-300">Preço sugerido de venda</div>
            {r.qty > 1 ? (
              // várias peças: destaque do preço de cada peça + total do pedido
              <div className="mt-2 grid grid-cols-2 gap-2">
                <PriceBox
                  title="Por peça"
                  value={r.unitPrice}
                  cost={r.withFailure}
                  profit={r.profitAmount}
                  highlight
                />
                <PriceBox
                  title={`Total · ${r.qty} un`}
                  value={r.total}
                  cost={r.totalCost}
                  profit={r.totalProfit}
                />
              </div>
            ) : (
              <>
                <div className="mt-1 text-right font-mono text-3xl font-black tabular-nums text-amber-300">{money(r.total)}</div>
                <div className="mt-2 flex justify-between text-xs text-zinc-400">
                  <span>Custo: <b className="text-zinc-200">{money(r.totalCost)}</b></span>
                  <span>Lucro: <b className="text-emerald-300">{money(r.totalProfit)}</b></span>
                </div>
              </>
            )}
          </div>
          {onApply && (
            <button type="button" className="btn btn-primary mt-3 w-full py-3 text-base" onClick={() => onApply(r)} disabled={!r.total}>
              <CheckCheck size={18} /> {applyLabel}
            </button>
          )}
          {onApply && r.qty > 1 && (
            <div className="mt-1.5 text-center text-xs text-zinc-400">
              O pedido recebe o <b className="text-zinc-200">total de {money(r.total)}</b> ({r.qty} × {money(r.unitPrice)})
            </div>
          )}
          <div className="mt-2 flex items-center gap-1 text-[11px] text-zinc-500">
            <Clock size={11} /> Preço = custo c/ falha × (1 + % lucro) ÷ (1 − % taxa)
          </div>
        </div>
      </div>
    </div>
  );
}
