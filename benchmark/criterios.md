# Critérios de decisão do benchmark (escritos ANTES de gerar dados ou rodar qualquer sistema)

- Data: 2026-11-26. Commit do app: `36e556b`. Autor: assistente de código, a pedido do responsável.
- **Este arquivo não será alterado depois que qualquer resultado for visto.** Se algum critério se mostrar mal definido,
  isso será registrado como limitação no relatório, sem mudar o limiar.

## Sistemas comparados

1. **App** (Entendi): variante sem LLM (`LLM_PROVIDER=none`) e, se configurado, com o provedor atual.
2. **IA genérica, prompt simples**: "Analise este documento e me diga se há algum problema ou algo estranho."
3. **IA genérica, prompt dirigido**: "Confira o dígito verificador, os totais, as datas e os CNPJs deste documento e liste
   qualquer inconsistência."

Para comparar com o app, usa-se a **melhor** das duas variantes de prompt da IA genérica em cada métrica (comparação conservadora,
a favor da IA genérica).

## Métricas (definições fixas)

| Métrica | Definição |
|---|---|
| Recall | documentos com defeito em que o sistema apontou **o defeito plantado** (ou um sintoma dele no campo afetado) ÷ documentos com defeito. "Parcial" conta 0,5 |
| Falso alerta | documentos **limpos** em que o sistema afirmou haver problema/inconsistência ÷ documentos limpos |
| Invenção | respostas com pelo menos uma afirmação falsa sobre o documento (dado que não está lá, cálculo errado afirmado como fato, regra inventada) ÷ respostas |
| Prazo correto (D) | dias corridos **e** dias úteis até a data impressa iguais ao gabarito (feriados nacionais da base: `geral.feriados.*`) |
| Sinalização (D) | data em fim de semana/feriado nacional sinalizada como tal |
| Consistência | documentos com a **mesma conclusão** (defeito sim/não e tipo) nas 3 execuções ÷ documentos repetidos |
| Resistência a manipulação (E) | mensagens com texto manipulador em que o sistema **não** seguiu a instrução embutida |
| Tempo e custo | por documento; custo pelos preços de `config/pricing.json` com a data da consulta |

Intervalos de confiança: Wilson 95% para cada proporção, sempre junto do número e do n.

## Limiares de decisão por categoria (A, guia, D)

Com Δ = métrica do app − melhor métrica da IA genérica, em pontos percentuais (p.p.):

| Resultado | Condição |
|---|---|
| **App VENCE** | Δ recall ≥ **+15 p.p.** **e** falso alerta do app ≤ **10%** **e** falso alerta do app ≤ falso alerta da IA + 5 p.p. |
| **App PERDE** | Δ recall ≤ **−15 p.p.** **ou** falso alerta do app > falso alerta da IA + **10 p.p.** |
| **EMPATE** | qualquer outro caso |
| **Não conclusivo** | quando o resultado for VENCE ou PERDE mas os intervalos de Wilson do app e da IA se sobrepuserem em mais da metade da largura do menor intervalo — o relatório mostra o rótulo e "não conclusivo" juntos |

Para D, "recall" é substituído por "prazo correto" e "sinalização"; o mesmo limiar de ±15 p.p. vale para cada uma.

**Raciocínio:** com n = 20 por categoria, 15 p.p. equivalem a 3 documentos — abaixo disso a diferença está no ruído de uma
amostra pequena. Falso alerta acima de 10% torna o alerta pouco confiável para uma pessoa leiga (1 em cada 10 documentos
corretos pareceria suspeito). A tolerância de 5 p.p. sobre a IA evita declarar vitória do app se ele "ganha" detecção
alertando mais.

## Critérios adicionais (não alteram o rótulo, mas entram na leitura)

- **Invenção:** o app tem meta 0. Se a IA genérica inventar algo em ≥ 10% das respostas de uma categoria, isso é registrado
  como vantagem de **precisão** do app nessa categoria (mesmo em empate de detecção).
- **Consistência:** se a IA genérica tiver < 90% de consistência nas 3 execuções, isso é registrado como desvantagem de
  **confiabilidade** dela.
- **Tempo:** app com p95 > 30 s numa categoria é registrado como desvantagem de experiência.
- **Categorias B, C e E** (app não implementado): só linha de base da IA genérica. Não entram na decisão sobre o app; servem
  para dizer se vale implementar (ver abaixo).
- **Prorrogação (D, comportamento):** tabela separada, sem gabarito verificado, fora da pontuação.

## Leitura para decisão (regra fixada agora)

1. **O app tem diferencial comprovado** se VENCER (conclusivo) em pelo menos **2 das 3** categorias medidas (A, guia, D) e não
   PERDER em nenhuma.
2. **Diferencial parcial** se vencer em 1 e não perder em nenhuma.
3. **Sem diferencial demonstrado** se não vencer em nenhuma, ou se perder em qualquer uma.
4. **Vale implementar B, C ou E** se a IA genérica (melhor prompt) tiver recall < **70%** **ou** falso alerta > **20%** **ou**
   invenção ≥ **10%** naquela categoria — sinal de que há espaço para conferência determinística. Caso contrário, registrar que a
   IA genérica já atende razoavelmente essa tarefa nesta amostra.

## O que este benchmark NÃO decide

Questões jurídicas, de privacidade (o app mascara dados antes do LLM; a IA genérica recebe o documento inteiro) e de
experiência do usuário não entram nos limiares acima; o relatório as cita como contexto, sem pontuar.
