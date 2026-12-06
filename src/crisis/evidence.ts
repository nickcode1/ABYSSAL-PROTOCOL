import type { EvidenceDef, EvidenceId } from './types';

/** The shared evidence vocabulary (DESIGN.md §4.2). Every crisis draws its variants from these. */
export const EVIDENCE: Record<EvidenceId, EvidenceDef> = {
  E1: { id: 'E1', name: 'Biometric anomaly', mode: 'BIO_VITALS', hint: 'Crew stress, sedation or O₂ readings that contradict what they say.' },
  E2: { id: 'E2', name: 'Contaminant trace', mode: 'BIO_VITALS', hint: 'A swab or air sample that comes back positive.' },
  E3: { id: 'E3', name: 'Signal spoofing', mode: 'SIGNAL_LOGIC', hint: 'A message whose source is not who, or where, it claims.' },
  E4: { id: 'E4', name: 'Log tampering', mode: 'SIGNAL_LOGIC', hint: 'Rewritten timestamps; records that disagree with each other.' },
  E5: { id: 'E5', name: 'Thermal bloom', mode: 'THERMAL_ENV', hint: 'Heat where nothing should be running.' },
  E6: { id: 'E6', name: 'Pressure oscillation', mode: 'THERMAL_ENV', hint: 'Gauges and seals pulsing on a cycle.' },
  E7: { id: 'E7', name: 'Tamper marks', mode: null, hint: 'Forced panels, respliced lines, fresh tool marks.' },
};

export const EVIDENCE_IDS = Object.keys(EVIDENCE) as EvidenceId[];
