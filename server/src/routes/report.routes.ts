import { Router } from 'express';
import {
  getReportController,
  analyzeSpeechSessionController,
  evaluateSpeechController,
} from '../controllers/report.controller.js';
import { authenticateJWT, optionalJWT } from '../middlewares/auth.middleware.js';

const router = Router();

// Public/Guest-friendly AI speech evaluation endpoint (keys stay safely server-side)
router.post('/evaluate', optionalJWT, evaluateSpeechController);

router.use(authenticateJWT);

router.post('/analyze', analyzeSpeechSessionController);
router.get('/:id', getReportController);

export default router;
