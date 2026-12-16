# Alex

- Antes de ejecutar `npm test` hace falta tener las dependencias instaladas. El script `pretest` (`scripts/check-deps.js`) ejecuta `npm install` solo si faltan, así que basta con lanzar `npm test`.
- Si `npm test` falla con "Cannot find module", ejecuta `npm install` y repite.
