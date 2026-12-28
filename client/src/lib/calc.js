import { parseNum } from './format';

/** linha de filamento: { filament_id, weight_g, hours, minutes } */
export const emptyLine = (filamentId = '') => ({ filament_id: filamentId, weight_g: '', hours: '', minutes: '' });

/**
 * Linhas de filamento do cálculo. Cálculos antigos (um filamento só, campos
 * filament_id / weight_g / hours / minutes no topo) viram uma única linha.
 */
export function getLines(input, fallbackFilamentId = '') {
  if (Array.isArray(input?.filament_lines) && input.filament_lines.length) return input.filament_lines;
  return [{
    filament_id: input?.filament_id ?? fallbackFilamentId ?? '',
    weight_g: input?.weight_g ?? '',
    hours: input?.hours ?? '',
    minutes: input?.minutes ?? '',
  }];
}

/** garante o formato atual (com filament_lines) — usado ao abrir pedidos antigos */
export function normalizeCalc(calc, fallbackFilamentId = '') {
  const { filament_id, weight_g, hours, minutes, ...rest } = calc || {};
  return { ...rest, filament_lines: getLines(calc, fallbackFilamentId).map((l) => ({ ...emptyLine(), ...l })) };
}

const lineHours = (l) => parseNum(l.hours) + parseNum(l.minutes) / 60;

/**
 * Calcula o preço sugerido de uma impressão 3D (valores por unidade e total).
 * Aceita vários filamentos, cada um com seus gramas e seu tempo de impressão.
 */
export function calculate(input, settings, filaments) {
  // modo de entrada: 'peca' (peso/tempo de 1 peça) ou 'placa' (totais da placa do fatiador)
  const inputMode = input.input_mode === 'placa' ? 'placa' : 'peca';
  const platePieces = Math.max(1, Math.round(parseNum(input.plate_pieces) || 1));
  const plateRuns = Math.max(1, Math.round(parseNum(input.plate_runs) || 1));
  const qty = inputMode === 'placa'
    ? platePieces * plateRuns
    : Math.max(1, Math.round(parseNum(input.quantity) || 1));
  const divisor = inputMode === 'placa' ? platePieces : 1; // valores informados -> por peça

  // cada filamento: gramas, tempo e custo de material (valores informados = da peça ou da placa)
  const lines = getLines(input).map((l) => {
    const fil = filaments.find((f) => String(f.id) === String(l.filament_id));
    const priceKg = fil ? Number(fil.price_kg) : 0;
    const w = parseNum(l.weight_g);
    return { filament: fil, priceKg, weight: w, hours: lineHours(l), material: (priceKg / 1000) * w };
  });
  const informedWeight = lines.reduce((a, l) => a + l.weight, 0);
  const informedHours = lines.reduce((a, l) => a + l.hours, 0);

  // daqui pra baixo tudo é por peça
  const weight = informedWeight / divisor;
  const hours = informedHours / divisor;
  const material = lines.reduce((a, l) => a + l.material, 0) / divisor;

  // extras e mão de obra podem ser "por peça" (padrão) ou "do pedido todo";
  // valores do pedido todo são rateados entre as peças para compor o preço unitário
  const extrasInformed = parseNum(input.extras);
  const laborInformed =
    input.labor_mode === 'tempo'
      ? (parseNum(input.labor_minutes) / 60) * parseNum(settings.labor_hour)
      : parseNum(input.labor_value);
  const extrasScope = input.extras_scope === 'pedido' ? 'pedido' : 'peca';
  const laborScope = input.labor_scope === 'pedido' ? 'pedido' : 'peca';
  const extras = extrasScope === 'pedido' ? extrasInformed / qty : extrasInformed;
  const labor = laborScope === 'pedido' ? laborInformed / qty : laborInformed;
  const failPct = parseNum(input.failure_pct) / 100;
  const profitPct = parseNum(input.profit_pct) / 100;
  const feePct = Math.min(parseNum(input.fee_pct) / 100, 0.99);

  const energy = (parseNum(settings.printer_watts) / 1000) * hours * parseNum(settings.energy_kwh);
  const depreciation = hours * parseNum(settings.machine_hour);
  const base = material + energy + depreciation + extras + labor;
  const withFailure = base * (1 + failPct);
  const withProfit = withFailure * (1 + profitPct);
  const unitPrice = withProfit / (1 - feePct);

  // nome para a lista de pedidos: "PLA" ou "PLA Vermelho + PETG Verde" (com cor/marca quando houver)
  const names = [...new Set(lines.map((l) => l.filament && [l.filament.name, l.filament.brand].filter(Boolean).join(' ')).filter(Boolean))];

  return {
    lines,
    filament: lines[0]?.filament,
    filamentLabel: names.join(' + '),
    priceKg: lines[0]?.priceKg ?? 0,
    qty,
    inputMode,
    platePieces,
    plateRuns,
    informedWeight,
    informedHours,
    weight,
    hours,
    material,
    energy,
    depreciation,
    extras,
    labor,
    extrasInformed,
    laborInformed,
    extrasScope,
    laborScope,
    base,
    failureAmount: withFailure - base,
    withFailure,
    profitAmount: withProfit - withFailure,
    feeAmount: unitPrice - withProfit,
    unitPrice,
    total: unitPrice * qty,
    totalCost: withFailure * qty,
    totalProfit: (withProfit - withFailure) * qty,
  };
}

export const emptyCalc = (settings = {}, filaments = []) => ({
  filament_lines: [emptyLine(filaments[0]?.id ?? '')],
  quantity: 1,
  input_mode: 'peca',
  plate_pieces: '',
  plate_runs: 1,
  extras: '',
  extras_scope: 'peca',
  labor_mode: 'valor',
  labor_scope: 'peca',
  labor_value: '',
  labor_minutes: '',
  failure_pct: settings.failure_pct ?? 10,
  profit_pct: settings.profit_pct ?? 100,
  fee_pct: settings.fee_pct ?? 0,
});

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const toStr = (n, d = 2) => String(round(n, d)).replace('.', ',');
const sig = (lines) => JSON.stringify(lines.map((l) => [String(l.filament_id ?? ''), String(l.weight_g ?? ''), String(l.hours ?? ''), String(l.minutes ?? '')]));

// minutos com 2 casas (ex.: 4h30 ÷ 23 = 11,74 min) para não perder precisão
const splitTime = (min) => {
  const m = Math.max(0, round(min, 2));
  const h = Math.floor(m / 60);
  return { hours: String(h), minutes: toStr(m - h * 60, 2) };
};

/** multiplica (placa) ou divide (peça) gramas e tempo de cada linha */
const scaleLine = (l, factor, weightDecimals) => {
  const totalMin = parseNum(l.hours) * 60 + parseNum(l.minutes);
  return {
    ...l,
    weight_g: l.weight_g === '' ? '' : toStr(parseNum(l.weight_g) * factor, weightDecimals),
    ...(totalMin ? splitTime(totalMin * factor) : {}),
  };
};

/** troca o modo de entrada convertendo os números (placa <-> peça) */
export function switchInputMode(input, mode) {
  const cur = input.input_mode === 'placa' ? 'placa' : 'peca';
  if (cur === mode) return input;
  const lines = getLines(input);
  const snap = input.plate_snapshot;
  const { plate_snapshot, filament_id, weight_g, hours, minutes, ...rest } = input;

  if (mode === 'placa') {
    // voltou sem editar nada: restaura exatamente os números originais da placa
    if (snap?.piece && sig(lines) === snap.piece) {
      return { ...rest, input_mode: 'placa', filament_lines: snap.plate };
    }
    // senão a quantidade atual vira as peças da placa (1 impressão)
    const n = Math.max(1, Math.round(parseNum(input.quantity) || 1));
    return {
      ...rest,
      input_mode: 'placa',
      plate_pieces: String(n),
      plate_runs: 1,
      filament_lines: lines.map((l) => scaleLine(l, n, 2)),
    };
  }

  // de "placa" para "por peça": divide pelos itens da placa
  const n = Math.max(1, Math.round(parseNum(input.plate_pieces) || 1));
  const runs = Math.max(1, Math.round(parseNum(input.plate_runs) || 1));
  const pieceLines = lines.map((l) => scaleLine(l, 1 / n, 3));
  return {
    ...rest,
    input_mode: 'peca',
    quantity: String(n * runs),
    filament_lines: pieceLines,
    plate_snapshot: { plate: lines, piece: sig(pieceLines) },
  };
}
