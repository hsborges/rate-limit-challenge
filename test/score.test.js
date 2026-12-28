import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createTestHarness } from "wrangler";

const server = createTestHarness({
  workers: [{ configPath: "./wrangler.jsonc" }],
});

before(() => server.listen());
after(() => server.close());

const consultar = (clientId, cpf = "52998224725") =>
  server.fetch(`/api/score?cpf=${cpf}`, {
    headers: clientId ? { "client-id": clientId } : {},
  });

test("calcula o score e informa o limite nos cabeçalhos", async () => {
  const res = await consultar("ok");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-RateLimit-Limit"), "1");
  assert.equal(res.headers.get("X-RateLimit-Remaining"), "0");
  assert.equal(res.headers.get("X-RateLimit-Reset-In"), "1000");
  assert.deepEqual(await res.json(), {
    cpf: "529.982.247-25",
    score: 308,
    message: "O score de 529.982.247-25 é 308",
  });
});

test("exige client-id e CPF válido", async () => {
  assert.equal((await consultar()).status, 401);
  assert.equal((await consultar("sem-cpf", "")).status, 400);
  assert.equal((await consultar("invalido", "11111111111")).status, 400);
});

test("requisições simultâneas: só uma passa, por cliente", async () => {
  const respostas = await Promise.all([
    ...Array.from({ length: 10 }, () => consultar("rajada")),
    consultar("outro"),
  ]);
  const codigos = respostas.map((res) => res.status);
  assert.equal(codigos.pop(), 200);
  assert.equal(codigos.filter((c) => c === 200).length, 1);
  assert.equal(codigos.filter((c) => c === 429).length, 9);
});

test("o excesso bloqueia por 2s, e insistir não estende o bloqueio", async () => {
  await consultar("bloqueio");
  const excesso = await consultar("bloqueio");
  assert.equal(excesso.status, 429);
  assert.equal(excesso.headers.get("X-RateLimit-Reset-In"), "2000");

  await sleep(1200); // passou da janela de 1s, mas ainda dentro da penalização
  const insistencia = await consultar("bloqueio");
  assert.equal(insistencia.status, 429);
  assert.equal(insistencia.headers.get("Retry-After"), "1"); // ~0,8s, arredondado para cima

  await sleep(Number(insistencia.headers.get("X-RateLimit-Reset-In")) + 50);
  assert.equal((await consultar("bloqueio")).status, 200);
});

test("a raiz redireciona para a documentação", async () => {
  const res = await server.fetch("/", { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(new URL(res.headers.get("Location")).pathname, "/docs");
  assert.equal((await server.fetch("/")).status, 200);
});
