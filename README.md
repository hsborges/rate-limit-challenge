# Rate Limit Challenge

Uma API que recusa, de propósito, quem pergunta rápido demais. Ela foi criada para ensinar a construir clientes para serviços web que impõem limites.

Você não vai alterar esta API. O seu trabalho é construir um serviço que a consome e que continua funcionando quando muita gente pergunta ao mesmo tempo.

Siga as seções na ordem: a ideia é provocar o problema antes de ler a explicação. Se só quer consultar um detalhe, vá direto à [referência da API](#referência-da-api).

## O cenário

Uma loja vende a prazo. Antes de aprovar uma venda, a pessoa do caixa digita o CPF do cliente, e o sistema da loja consulta o score em um serviço externo. O contrato com esse serviço dá à loja inteira uma única identificação, o `client-id`, e um limite de requisições. Quem integrou os sistemas não deu atenção ao limite.

Durante a semana, com uma venda de cada vez, tudo funciona. No sábado, dez caixas consultam ao mesmo tempo e começam a aparecer erros. As pessoas fazem o que qualquer um faria: clicam de novo, e de novo. A fila cresce, e as consultas continuam falhando.

Agora o problema é seu. Você cuida do sistema da loja, mas o serviço de score é de outra empresa: não dá para aumentar o limite nem pedir outro `client-id`. Só dá para mudar o jeito de perguntar.

**Como atender todos os caixas sem que o serviço de score recuse nenhuma consulta?**

> A história é inventada, e o score também: ele é só uma soma ponderada dos dígitos do CPF. Nenhum dado real é consultado. Mesmo assim, não use CPFs de pessoas reais nos testes.

## O que você vai aprender

Ao terminar os desafios, você deve conseguir:

1. ler, na resposta de um serviço, quanto esperar antes da próxima requisição;
2. fazer todas as requisições de um serviço passarem por um único controle de ritmo;
3. evitar requisições desnecessárias;
4. se recuperar de um bloqueio sem perder consultas nem piorar a situação;
5. decidir o que responder quando a demanda passa do limite;
6. explicar por que a solução muda quando há mais de um processo.

Cada item corresponde ao desafio de mesmo número.

### Antes de começar

Você precisa de:

- saber fazer uma requisição HTTP e criar um servidor HTTP simples, na linguagem que preferir;
- noções de código assíncrono ou de threads;
- Git, `curl` e [Node.js](https://nodejs.org/) 22.19 ou mais recente (o Node é para rodar esta API);
- um terminal com shell Unix: Linux, macOS ou WSL no Windows.

Não é preciso ter conta na Cloudflare: a API roda inteira na sua máquina.

## Primeiro experimento

Você vai repetir o sábado da loja no seu terminal. Primeiro, suba a API:

```sh
git clone https://github.com/hsborges/rate-limit-challenge.git
cd rate-limit-challenge
npm install
npm run dev
```

Ela atende em `http://localhost:8787`. Se essa porta estiver ocupada, use `npm run dev -- --port 8788` e ajuste o endereço nos comandos. Deixe esse terminal à vista: ele mostra uma linha para cada requisição recebida.

Em outro terminal, guarde o endereço da consulta:

```sh
URL='http://localhost:8787/api/score?cpf=52998224725'
```

Entre um passo e outro, espere uns três segundos, para um não atrapalhar o seguinte.

**Passo 1: um caixa, uma consulta.**

```sh
curl -i -H 'client-id: minha-equipe' "$URL"
```

A resposta traz o status `200`, alguns cabeçalhos sobre o limite e o score.

**Passo 2: dez caixas ao mesmo tempo.** Antes de rodar, dê o seu palpite: quantas das dez consultas voltam com `200`?

```sh
( for i in 1 2 3 4 5 6 7 8 9 10; do
    curl -s -o /dev/null -w '%{http_code}\n' -H 'client-id: minha-equipe' "$URL" &
  done; wait ) | sort | uniq -c
```

O `&` dispara cada consulta sem esperar a anterior. A saída mostra quantas respostas vieram com cada status.

**Passo 3: clicar de novo até funcionar.** São doze tentativas, uma a cada meio segundo. Quantas você acha que dão certo?

```sh
for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
  curl -s -w ' %{http_code}\n' -H 'client-id: minha-equipe' "$URL"
  sleep 0.5
done
```

Acompanhe o número depois de `Aguarde`. O que o faz diminuir? O que o faz voltar ao início?

**Passo 4: esperar a vez.** São seis consultas, com um segundo de pausa depois de cada uma. O tempo total é quase o mesmo do passo 3. E o número de scores?

```sh
for i in 1 2 3 4 5 6; do
  curl -s -w ' %{http_code}\n' -H 'client-id: minha-equipe' "$URL"
  sleep 1
done
```

<details>
<summary>Compare com o esperado (abra depois de rodar os quatro passos)</summary>

No passo 2, uma consulta recebe `200` e nove recebem `429`. Nos passos 3 e 4, o padrão é este:

```text
segundos   0    0,5  1    1,5  2    2,5  3    3,5  4    4,5  5    5,5
passo 3    200  429  429  429  429  200  429  429  429  429  200  429
passo 4    200       200       200       200       200       200
```

O passo 3 fez doze requisições e obteve três scores. O passo 4 fez seis e obteve seis. Perguntar mais rápido rendeu menos.

Se o seu resultado foi diferente, espere três segundos e repita o passo. Ele pode ter começado antes de o bloqueio anterior terminar.

</details>

## As regras do limite

- Cada `client-id` pode fazer **1 requisição por segundo**. A contagem começa quando a requisição chega à API, não na virada do relógio.
- A primeira requisição além do limite recebe `429` e **bloqueia o `client-id` por 2 segundos**, contados a partir dela.
- Durante o bloqueio, toda requisição com esse `client-id` recebe `429`. Insistir não aumenta a espera, mas também não a encurta.
- Um `400`, de CPF ausente ou inválido, gasta a vez como um `200`. Um `401`, de `client-id` ausente, não gasta: a API nem sabe de quem seria a vez.

```mermaid
stateDiagram-v2
    direction LR
    state "Vez usada" as Usada
    [*] --> Livre
    Livre --> Usada: requisição (200 ou 400)
    Usada --> Livre: passa 1 s
    Usada --> Bloqueado: outra requisição (429)
    Bloqueado --> Bloqueado: insistência (429)
    Bloqueado --> Livre: passam 2 s desde o primeiro 429
```

Agora o passo 3 faz sentido. A primeira tentativa depois do bloqueio funciona. A seguinte chega meio segundo depois, cedo demais, e inicia outro bloqueio.

A API também avisa quanto esperar. Volte à resposta do passo 1 e procure `Retry-After` e `X-RateLimit-Reset-In`.

### Por que APIs fazem isso

Quem mantém uma API costuma ter três motivos para impor um limite:

- **Capacidade.** Cada requisição ocupa processador, memória e conexões. Recusar algumas cedo é melhor do que atender todas mal.
- **Divisão justa.** Muitos clientes usam o mesmo servidor. O limite impede que o erro de um consuma a parte dos outros.
- **Custo.** Cada consulta pode custar dinheiro a quem oferece o serviço.

Do lado do cliente, o combinado é: identificar-se sempre do mesmo jeito, respeitar o ritmo antes de ser recusado, parar quando for recusado e não gastar requisições à toa.

## As consequências

Ignorar o limite custa mais do que uma resposta perdida. Veja o que acontece na loja quando o seu serviço trata mal o limite:

| O que o serviço faz | O que acontece | Desafio |
|---|---|---|
| Trata a falta de score como score zero | O `429` não traz score. A loja nega a venda por causa de uma fila, e ninguém percebe o erro. | [1](#1-uma-consulta-de-cada-vez) e [4](#4-alguém-furou-a-fila) |
| Dispara todas as consultas de uma vez | Uma passa e as outras são recusadas. O bloqueio atinge até quem ainda nem perguntou. | [2](#2-dez-caixas-ao-mesmo-tempo) |
| Repassa consultas repetidas ou com CPF inválido | Cada uma gasta a vez de uma consulta útil. | [3](#3-a-mesma-pergunta-duas-vezes) |
| Insiste sem esperar | Recebe no máximo um score a cada 2 segundos, metade do que o limite permite. | [4](#4-alguém-furou-a-fila) |
| Aceita uma fila sem fim | Com trinta consultas na fila, a última espera cerca de meio minuto. O cliente pode já ter ido embora. | [5](#5-a-fila-não-para-de-crescer) |
| Controla o ritmo em cada cópia do serviço | Cada cópia parece correta sozinha. Juntas, elas passam do limite. | [6](#6-a-loja-abre-uma-filial) |

### Quanto custa cada comportamento

Enviamos 10 consultas ao mesmo tempo, com um único `client-id`, e mudamos só o comportamento do cliente. O melhor tempo possível é 9 segundos: a primeira sai na hora, e as outras nove, uma por segundo.

| O que o cliente faz | Requisições enviadas | Recusas (`429`) | Última resposta útil |
|---|---:|---:|---:|
| Envia tudo e não repete | 10 | 9 | 9 consultas ficam sem score |
| Repete imediatamente | milhares | quase todas | 18 s |
| Espera 1 s fixo e repete | 100 | 90 | 19 s |
| Espera 3 s fixos e repete | 55 | 45 | 28 s |
| Espera o `Retry-After` e repete, cada consulta por si | 55 | 45 | 18 s |
| **Nunca passa do limite** | **10** | **0** | **9 s** |

Os valores são aproximados e foram medidos com a API rodando localmente.

Repare na penúltima linha. Mesmo obedecendo ao `Retry-After`, o cliente leva o dobro do tempo, porque todas as consultas recusadas acordam juntas:

```text
 0 s   10 consultas saem juntas    1 passa, 9 são recusadas
 2 s    9 acordam juntas           1 passa, 8 são recusadas
 4 s    8 acordam juntas           1 passa, 7 são recusadas
 ...
18 s    a última acorda sozinha    passa
```

Esse efeito se chama *thundering herd* (efeito manada). Tratar o `429` é necessário, mas é o plano B: o plano A é não provocá-lo.

### Fora deste exercício

Em serviços reais, o preço pode ser maior: cobrança pelo excedente ou suspensão do acesso, conforme o contrato. Aqui também há um: se a API estiver publicada, cada recusa gasta a [cota diária](#implantação) de quem a hospeda. Quem insiste sem parar pode derrubá-la para todo mundo.

## Os desafios

Construa, em um repositório seu e na linguagem que preferir, um serviço que recebe consultas de score e as repassa a esta API. Os desafios são cumulativos: cada um parte do resultado do anterior. Tente resolver antes de abrir a dica.

Use sempre `client-id: minha-equipe`. A API aceita qualquer valor, então daria para escapar do limite trocando de `client-id` a cada requisição. Não vale: na loja, ele vem do contrato.

### Como conferir por conta própria

O terminal da API é o seu juiz. Ele mostra uma linha por requisição recebida, com o status da resposta:

```text
[wrangler:info] GET /api/score 200 OK (24ms)
[wrangler:info] GET /api/score 429 Too Many Requests (9ms)
```

Tecle `c` nele para limpar a tela antes de cada teste.

Para simular os caixas, cole estas duas funções em outro terminal, dentro da pasta `rate-limit-challenge` (`gerar` usa uma biblioteca instalada nela):

```sh
gerar() {
  node -e 'import { cpf } from "cpf-cnpj-validator";
    for (let i = 0; i < process.argv[1]; i++) console.log(cpf.generate())' "$1"
}

rajada() {
  ( while read -r cpf; do
      echo "$cpf $(curl -s -w ' %{http_code} em %{time_total}s' "$1?cpf=$cpf")" &
    done; wait )
}
```

- `gerar 10` imprime dez CPFs fictícios, com dígitos verificadores válidos.
- `rajada` lê uma lista de CPFs e consulta todos ao mesmo tempo no endereço indicado. Cada linha da saída traz o CPF pedido, a resposta, o status e o tempo de espera.

Os comandos supõem que o seu serviço atende em `http://localhost:3000/score?cpf=...` e devolve pelo menos o CPF e o score. Se o endereço for outro, ajuste. As funções valem só para o terminal em que você as colou.

### 1. Uma consulta de cada vez

**Objetivo:** escrever um programa que consulta uma lista de CPFs, um por vez, no ritmo que a API permite. Ele vira um serviço no próximo desafio.

**Critério de aceite:** crie a lista com `gerar 10 > cpfs.txt` e insira `11111111111`, que é inválido, no meio dela. O programa termina em cerca de 10 segundos, com dez scores e um aviso de CPF inválido. O terminal da API não mostra nenhum `429`.

<details>
<summary>Dica</summary>

Os cabeçalhos de cada resposta dizem quanto esperar antes da próxima requisição. Isso vale também para o `400`.

</details>

**Para refletir:** e se o programa disparasse uma consulta a cada 1000 ms exatos, sem esperar a resposta da anterior? Teste. Por que a API ainda recusa algumas?

### 2. Dez caixas ao mesmo tempo

**Objetivo:** transformar o programa em um serviço que recebe consultas simultâneas e responde a todas.

**Critério de aceite:** rode a rajada duas vezes seguidas.

```sh
gerar 10 | rajada http://localhost:3000/score
```

Em cada rodada, as dez linhas trazem um score, e o CPF do começo da linha é o mesmo da resposta. A última chega entre 9 e 10 segundos; com esse limite, não há como ser antes. O terminal da API só mostra `200`.

<details>
<summary>Dica</summary>

Uma espera dentro de cada consulta não resolve: as dez esperam juntas e disparam juntas. Todas precisam passar pelo mesmo ponto de controle. Pesquise *fila* e *Singleton*.

</details>

**Para refletir:** se alguém criar outra tela que também consulta o score, o que garante que ela vai passar pelo mesmo controle?

### 3. A mesma pergunta duas vezes

O mesmo cliente passa por dois caixas. Outro caixa erra um dígito do CPF. As duas situações gastam a vez de quem está esperando.

**Objetivo:** gastar o limite só com perguntas que ainda não têm resposta.

**Critério de aceite:** dez consultas simultâneas do mesmo CPF recebem o score e geram uma única linha no terminal da API.

```sh
yes 52998224725 | head -n 10 | rajada http://localhost:3000/score
```

Repita o comando: nenhuma linha nova. Depois consulte um CPF inválido: o seu serviço o recusa, e também não aparece linha nova.

```sh
echo 11111111111 | rajada http://localhost:3000/score
```

<details>
<summary>Dica</summary>

Guardar cada resposta é só metade do caminho: as dez consultas chegam antes de existir uma resposta guardada. O que a segunda deveria encontrar? Quanto ao CPF, os dois últimos dígitos são calculados a partir dos outros nove. Dá para conferi-los sem perguntar a ninguém. Pesquise *cache* e *request coalescing*.

</details>

**Para refletir:** aqui, o score de um CPF nunca muda. Em um serviço real, por quanto tempo uma resposta guardada continuaria valendo? O que a loja arrisca quando ela envelhece?

### 4. Alguém furou a fila

Outro sistema da loja usa o mesmo `client-id` e não passa pelo seu controle.

**Objetivo:** se recuperar de um `429` sem perder consultas e sem insistir à toa.

**Critério de aceite:** rode a rajada com um intruso no meio.

```sh
( gerar 10 | rajada http://localhost:3000/score &
  sleep 3
  curl -s -w ' intruso\n' -H 'client-id: minha-equipe' 'http://localhost:8787/api/score?cpf=52998224725'
  wait )
```

As dez consultas terminam com score. O terminal da API mostra no máximo dois `429`: o do intruso e o do seu serviço.

<details>
<summary>Dica</summary>

O bloqueio atinge o `client-id` inteiro, não só a consulta que recebeu o `429`. Quem mais precisa esperar? Pesquise *retry* e *backoff*.

</details>

**Para refletir:** repetir uma consulta é inofensivo, porque consultar não altera nada. E se a requisição fosse a cobrança da compra?

### 5. A fila não para de crescer

Na véspera de um feriado, chegam mais clientes do que o limite permite atender. Nenhuma fila resolve isso: ela só adia a má notícia.

**Objetivo:** dar uma resposta rápida e útil a quem não vai ser atendido a tempo.

**Critério de aceite:** decida quantas consultas podem esperar ao mesmo tempo (dez, por exemplo) e mande trinta.

```sh
gerar 30 | rajada http://localhost:3000/score
```

Umas dez recebem o score, a última por volta de 10 segundos. As outras são recusadas na hora, com a indicação de quando tentar de novo. O terminal da API só mostra as consultas aceitas.

<details>
<summary>Dica</summary>

Agora é o seu serviço que impõe um limite. No lugar de quem perguntou, que status e que cabeçalhos você gostaria de receber? Pesquise *backpressure* e *load shedding*.

</details>

**Para refletir:** se quem perguntou já desistiu de esperar, ainda vale gastar o limite com essa consulta?

### 6. A loja abre uma filial

As duas lojas usam o mesmo contrato, e cada uma roda a sua cópia do serviço.

**Objetivo:** manter um único controle de ritmo entre processos diferentes.

**Critério de aceite:** suba duas cópias do serviço, nas portas 3000 e 3001, e divida a rajada entre elas.

```sh
( gerar 5 | rajada http://localhost:3000/score &
  gerar 5 | rajada http://localhost:3001/score &
  wait )
```

As dez consultas terminam com score, a última entre 9 e 10 segundos. O terminal da API não mostra nenhum `429`.

<details>
<summary>Dica</summary>

Um Singleton é único dentro de um processo, e aqui há dois. O controle precisa ficar em um lugar que as duas cópias consultem. [Esta API enfrenta o mesmo problema](#como-esta-api-resolve-o-mesmo-problema). Pesquise *rate limiting distribuído*.

</details>

**Para refletir:** e se cada cópia usasse metade do ritmo, uma consulta a cada 2 segundos? Dê o seu palpite e teste.

## Como esta API resolve o mesmo problema

O desafio 6 vale também para o servidor. Esta API roda no [Cloudflare Workers](https://developers.cloudflare.com/workers/), que executa o mesmo código em várias instâncias (cópias) ao mesmo tempo, e cada uma só enxerga a própria memória. Se cada cópia contasse sozinha, duas requisições do mesmo cliente poderiam cair em cópias diferentes, e as duas passariam.

A solução, em [`src/RateLimiter.js`](src/RateLimiter.js), é um [Durable Object](https://developers.cloudflare.com/durable-objects/) por `client-id`: um objeto com nome e memória própria, do qual existe uma única instância no mundo. Não importa qual cópia recebeu a requisição: todas perguntam ao mesmo contador.

```mermaid
flowchart LR
    A[Cliente A] --> I1[Instância 1]
    A --> I2[Instância 2]
    B[Cliente B] --> I2
    I1 --> CA[(Contador de A)]
    I2 --> CA
    I2 --> CB[(Contador de B)]
```

Você não precisa de um Durable Object para aproveitar as ideias:

- **Uma decisão compartilhada precisa de um único dono.** Só o contador decide de quem é a vez.
- **Coordene só o necessário.** Há um contador por cliente, não um para todos: clientes diferentes não esperam uns pelos outros.
- **Coordenar tem custo.** Cada requisição faz uma viagem a mais até o contador, e ele tem a sua própria cota.

## Referência da API

`GET /api/score?cpf=52998224725`, com o cabeçalho `client-id`.

- `cpf`: com ou sem pontuação.
- `client-id`: qualquer texto não vazio. Cada valor tem o seu próprio limite. Se a API for compartilhada, escolha um que só você use.

A documentação interativa (Swagger) fica em `/docs`, e `/` redireciona para lá.

| Status | Quando | Corpo | Gasta a vez? |
|---|---|---|---|
| 200 | Score calculado | `{"cpf":"529.982.247-25","score":308,"message":"..."}` | Sim |
| 400 | CPF ausente ou inválido | `{"message":"CPF inválido"}` ou `{"message":"CPF é obrigatório"}` | Sim |
| 401 | `client-id` ausente | `Client ID is required` (texto puro, não JSON) | Não |
| 429 | Limite excedido | `{"error":"Aguarde 2000ms"}` | O primeiro inicia o bloqueio |

Exceto no 401, toda resposta de `/api/score` informa a situação do limite:

| Cabeçalho | Significado | Em um 200 | Em um 429 logo depois |
|---|---|---|---|
| `Retry-After` | Quanto falta para poder perguntar de novo, em segundos inteiros, arredondado para cima | `1` | `2` |
| `X-RateLimit-Reset-In` | O mesmo, em milissegundos e sem arredondar | `1000` | `2000` |
| `X-RateLimit-Reset` | Quando isso acontece (timestamp Unix em segundos, arredondado para cima) | `1798479809` | `1798479810` |
| `X-RateLimit-Limit` | Requisições permitidas por janela | `1` | `1` |
| `X-RateLimit-Remaining` | Requisições restantes na janela (com limite 1, sempre zero) | `0` | `0` |

## Desenvolvimento

Esta seção é para quem mantém o projeto; os desafios não pedem mudanças aqui.

```sh
npm install
npm run dev
npm test
```

Os testes conferem as respostas da API, o limite e o bloqueio.

## Implantação

```sh
npx wrangler login
npm run deploy
```

O limitador usa um Durable Object por `client-id`, disponível no plano gratuito da Cloudflare até uma cota diária (100 mil requisições em dezembro de 2026). Acima dela, `/api/score` passa a falhar até a cota renovar, às 00:00 UTC.

As respostas `429` também contam para essa cota.
