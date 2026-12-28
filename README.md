# Rate Limit Challenge

API com restrições propositais, criada para ensinar como construir clientes para serviços web que impõem limites. O score é fictício: uma soma ponderada dos dígitos do CPF, sem consulta a dados reais.

Roda em [Cloudflare Workers](https://developers.cloudflare.com/workers/).

## A API

`GET /api/score?cpf=52998224725`, com o cabeçalho `client-id`:

```sh
curl -i -H 'client-id: minha-equipe' 'http://localhost:8787/api/score?cpf=52998224725'
```

| Status | Quando |
|---|---|
| 200 | Score calculado |
| 400 | CPF ausente ou inválido (também consome o limite) |
| 401 | Cabeçalho `client-id` ausente |
| 429 | Limite excedido |

A documentação interativa (Swagger) fica em `/docs`.

## As restrições

- Cada `client-id` pode fazer **1 requisição por segundo**.
- Exceder o limite **bloqueia o cliente por 2 segundos**. Insistir durante o bloqueio não o estende, mas continua retornando 429.

Exceto no 401, toda resposta de `/api/score` informa a situação do limite:

| Cabeçalho | Significado |
|---|---|
| `X-RateLimit-Limit` | Requisições permitidas por janela |
| `X-RateLimit-Remaining` | Requisições restantes na janela |
| `X-RateLimit-Reset` | Quando a janela termina (timestamp em segundos) |
| `X-RateLimit-Reset-In` | Quanto falta para terminar (ms) |
| `Retry-After` | Quanto falta para terminar (s, com decimais) |

## Desafio

Construa um serviço que receba várias consultas simultâneas de score e responda a todas sem receber nenhum 429, usando um único `client-id`. Para pensar:

- Como garantir que todo o seu código compartilhe o mesmo controle de vazão? (dica: Singleton e fila)
- O que fazer com consultas repetidas para o mesmo CPF?
- Se um 429 acontecer mesmo assim, quando tentar de novo?
- O que muda se o seu serviço rodar em mais de um processo?

O próprio servidor enfrenta a última pergunta: veja [`src/RateLimiter.js`](src/RateLimiter.js).

## Desenvolvimento

```sh
npm install
npm run dev     # http://localhost:8787
npm test
```

## Implantação

```sh
npx wrangler login
npm run deploy
```

O limitador usa um Durable Object por `client-id`, disponível no plano gratuito da Cloudflare até uma cota diária (100 mil requisições em dezembro de 2026). Acima dela, `/api/score` passa a falhar até a cota renovar, às 00:00 UTC.
