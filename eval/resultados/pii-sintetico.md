# Redação de PII — casos sintéticos

- Data: 2026-11-25
- Casos: 104 (gerador determinístico em `eval/pii/casos.ts`; dados inventados)
- **Mascarado**: o dado virou token. **Bloqueado**: a segunda varredura achou resíduo e nada iria ao provedor (o documento usa só regras locais). **Vazou**: o dado (ou 6 dígitos seguidos dele) seguiria para o provedor.

| Categoria | Tipo | Casos | Mascarados | Bloqueados | Vazaram | Taxa de vazamento |
|---|---|---|---|---|---|---|
| cpf | estruturado (meta 0) | 30 | 30 | 0 | 0 | 0% |
| cnpj | estruturado (meta 0) | 10 | 10 | 0 | 0 | 0% |
| email | estruturado (meta 0) | 10 | 10 | 0 | 0 | 0% |
| telefone | estruturado (meta 0) | 12 | 12 | 0 | 0 | 0% |
| placa | estruturado (meta 0) | 12 | 12 | 0 | 0 | 0% |
| nome | heurístico (limitação conhecida) | 18 | 15 | 0 | 3 | 17% |
| endereco | heurístico (limitação conhecida) | 12 | 9 | 0 | 3 | 25% |

## Vazamentos

- nome: nome-05 (minúsculas sem rótulo)
- nome: nome-11 (minúsculas sem rótulo)
- nome: nome-17 (minúsculas sem rótulo)
- endereco: endereco-03 (sem rótulo)
- endereco: endereco-07 (sem rótulo)
- endereco: endereco-11 (sem rótulo)

A redação por regex e heurística **nunca garante 0%** para nomes e endereços sem rótulo. Por isso, no plano gratuito, use só documentos sintéticos.
