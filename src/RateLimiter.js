import { DurableObject } from "cloudflare:workers";

export const POINTS = 1;
const DURATION_MS = 1000;
const BLOCK_DURATION_MS = 2000;

/**
 * Contador de requisições de um cliente (há uma instância por client-id).
 *
 * Um Worker roda em várias instâncias ao mesmo tempo, e cada uma tem a sua memória. O Durable
 * Object é único no mundo para cada client-id, então todas consultam o mesmo contador.
 */
export class RateLimiter extends DurableObject {
  // Só em memória: o objeto é descartado após segundos ocioso, mais do que a maior janela (2s).
  consumed = 0;
  expiresAt = 0;

  consume() {
    const now = Date.now();

    if (now >= this.expiresAt) {
      this.consumed = 0;
      this.expiresAt = now + DURATION_MS;
    }

    this.consumed++;

    // Só o primeiro excesso inicia a penalização; insistir durante o bloqueio não a estende
    if (this.consumed === POINTS + 1) this.expiresAt = now + BLOCK_DURATION_MS;

    return {
      allowed: this.consumed <= POINTS,
      remaining: Math.max(POINTS - this.consumed, 0),
      msBeforeNext: this.expiresAt - now,
    };
  }
}
