import { Router } from 'express';

/** Mounted at /vocab (see controllers/vocab.controller.js). */
export function vocabRoutes(controller) {
  const router = Router();
  router.get('/', controller.whole);
  router.get('/_status', controller.status);
  router.post('/_reload', controller.reload);
  router.get('/:name', controller.term);
  return router;
}
