// Erro de regra de negócio: vira uma resposta JSON com status e código para a tela mostrar.
export class ErroNegocio extends Error {
  constructor(mensagem, { status = 400, codigo = 'REGRA_NEGOCIO' } = {}) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}
export const invalido = (msg) => new ErroNegocio(msg, { status: 400, codigo: 'DADO_INVALIDO' });
