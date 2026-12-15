// A nuvem roda em UTC. Aqui o "hoje", a semana, o mês e os últimos 7/30 dias são calculados no fuso da empresa (padrão: Brasília, UTC-3).
const MIN = 60_000;

// Data "de parede" no fuso: um Date cujos campos UTC são a data/hora local.
const local = (ms, fuso) => new Date(ms + fuso * MIN);
// Converte uma data de parede (ano, mês, dia) de volta para o instante real em ms.
const instante = (ano, mes, dia, fuso) => Date.UTC(ano, mes, dia) - fuso * MIN;

export function inicioDoDia(agora, fuso) {
  const d = local(agora, fuso);
  return instante(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), fuso);
}

// Mesmas regras do servidor local: período atual e o anterior cobrindo o mesmo tempo já decorrido.
export function periodosRanking(periodo, agora, fuso) {
  const d = local(agora, fuso);
  const a = d.getUTCFullYear(), m = d.getUTCMonth(), dia = d.getUTCDate();
  let inicio, anteriorInicio;
  if (periodo === 'hoje') {
    inicio = instante(a, m, dia, fuso);
    anteriorInicio = instante(a, m, dia - 1, fuso);
  } else if (periodo === 'semana') {
    const desdeSegunda = (d.getUTCDay() + 6) % 7;
    inicio = instante(a, m, dia - desdeSegunda, fuso);
    anteriorInicio = instante(a, m, dia - desdeSegunda - 7, fuso);
  } else if (periodo === '7d' || periodo === '30d') {
    // Janela corrida: hoje e os dias anteriores (7 ou 30 no total), comparada com a janela de mesmo tamanho antes dela.
    const n = periodo === '7d' ? 7 : 30;
    inicio = instante(a, m, dia - (n - 1), fuso);
    anteriorInicio = instante(a, m, dia - (2 * n - 1), fuso);
  } else if (periodo === 'mes') {
    inicio = instante(a, m, 1, fuso);
    anteriorInicio = instante(a, m - 1, 1, fuso);
  } else if (periodo === 'semana-passada' || periodo === 'mes-passado') {
    // Período fechado (segunda a domingo, ou o mês inteiro), comparado com o período fechado antes dele.
    let ini, fim, antIni;
    if (periodo === 'semana-passada') {
      const desdeSegunda = (d.getUTCDay() + 6) % 7;
      ini = instante(a, m, dia - desdeSegunda - 7, fuso);
      fim = instante(a, m, dia - desdeSegunda, fuso);
      antIni = instante(a, m, dia - desdeSegunda - 14, fuso);
    } else {
      ini = instante(a, m - 1, 1, fuso);
      fim = instante(a, m, 1, fuso);
      antIni = instante(a, m - 2, 1, fuso);
    }
    return { periodo, inicio: ini, fim, anteriorInicio: antIni, anteriorFim: ini };
  } else return null;
  const decorrido = agora - inicio;
  return { periodo, inicio, fim: agora + 1, anteriorInicio, anteriorFim: Math.min(inicio, anteriorInicio + decorrido + 1) };
}
