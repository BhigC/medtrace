import type { ArtifactRole } from "../types";

export const DEMO_LABEL = "medtrace-demo";

export interface SampleArtifactTemplate {
  id: string;
  role: Exclude<ArtifactRole, "unclassified">;
  summary: string;
  description: string;
}

export interface SampleLinkTemplate {
  fromId: string;
  toId: string;
  typeName?: string;
}

export interface SampleDataset {
  projectName: string;
  safetyClass: string;
  artifacts: SampleArtifactTemplate[];
  links: SampleLinkTemplate[];
}

/**
 * Sample IEC 62304 Class C medical device dataset for Smart Insulin Pump Firmware v2.4.
 * Structured with 3 intentional compliance gaps out-of-the-box:
 * 1. REQ-3 has no linked Risk / FMEA (MISSING_RISK)
 * 2. REQ-4 has no linked Verification Test (MISSING_TEST)
 * 3. All 12 regulated artifacts start unsigned (UNSIGNED_ARTIFACT)
 */
export const SAMPLE_MEDTECH_DATASET: SampleDataset = {
  projectName: "Smart Insulin Pump Firmware v2.4",
  safetyClass: "IEC 62304 Class C",
  artifacts: [
    {
      id: "UN-1",
      role: "need",
      summary: "[UN-1] Accurate Basal & Bolus Insulin Delivery",
      description:
        "Clinical User Need (Smart Insulin Pump Firmware v2.4, IEC 62304 Class C): Patients and clinicians require programmable basal delivery and mealtime bolus dosing within +/- 2% volumetric accuracy across 0.05 U to 25.0 U increments.",
    },
    {
      id: "UN-2",
      role: "need",
      summary: "[UN-2] Automated Occlusion & Critical Power Safety Alerts",
      description:
        "Clinical User Need (Smart Insulin Pump Firmware v2.4, IEC 62304 Class C): The pump must detect infusion line occlusions and critical battery or firmware watchdog faults early enough to alert the patient before glycemic harm occurs.",
    },
    {
      id: "REQ-1",
      role: "req",
      summary: "[REQ-1] Stepper Motor Micro-Dosing Control (+/- 2% Accuracy)",
      description:
        "Software Requirement (IEC 62304 Class C): Closed-loop stepper control task shall compute pulse timing from optical encoder feedback and halt delivery if step error exceeds +/- 2% over any 0.5 U window.",
    },
    {
      id: "REQ-2",
      role: "req",
      summary: "[REQ-2] Maximum Single Bolus Cap & Two-Step Confirmation Guard",
      description:
        "Software Requirement (IEC 62304 Class C): Firmware shall enforce a configurable maximum single bolus ceiling (default 15.0 U, hard limit 25.0 U) and require explicit two-step user confirmation with a 10-second debounce guard.",
    },
    {
      id: "REQ-3",
      role: "req",
      summary: "[REQ-3] Upstream Pressure Sensor Occlusion Detection (< 30s)",
      description:
        "Software Requirement (IEC 62304 Class C): Firmware shall sample the inline strain-gauge pressure transducer at 10 Hz and assert an infusion-blocked alarm within 30 seconds of exceeding 18 psi.",
    },
    {
      id: "REQ-4",
      role: "req",
      summary: "[REQ-4] Dual-Channel Critical Battery & Watchdog Fault Alarm",
      description:
        "Software Requirement (IEC 62304 Class C): Hardware watchdog supervisor and fuel-gauge monitor shall trigger redundant audible and haptic alarms when remaining reserve drops below 15 minutes or main loop heartbeat stalls > 250 ms.",
    },
    {
      id: "RISK-1",
      role: "risk",
      summary:
        "[RISK-1] FMEA-001: Stepper Encoder Drift Causing Under/Over-Delivery (RPN 140)",
      description:
        "ISO 14971 FMEA Hazard Analysis: Optical encoder contamination or step slip leads to insulin under-delivery (hyperglycemia) or over-delivery (severe hypoglycemia). Mitigation: closed-loop pulse verification and immediate motor cutoff on encoder mismatch.",
    },
    {
      id: "RISK-2",
      role: "risk",
      summary:
        "[RISK-2] FMEA-002: UI Double-Tap Triggering Unintended Bolus Dose (RPN 180)",
      description:
        "ISO 14971 FMEA Hazard Analysis: Touchscreen bounce or accidental pocket activation triggers duplicate bolus delivery. Mitigation: hard bolus ceiling, two-step confirmation modal, and 10-second inter-bolus lockout.",
    },
    {
      id: "RISK-3",
      role: "risk",
      summary:
        "[RISK-3] FMEA-003: Silent Watchdog Hang During Critical Battery Depletion (RPN 210)",
      description:
        "ISO 14971 FMEA Hazard Analysis: Firmware deadlock prevents low-battery alert before pump shutdown, leaving patient unaware basal insulin stopped. Mitigation: independent hardware watchdog drives piezo buzzer directly on missed kick.",
    },
    {
      id: "TEST-1",
      role: "test",
      summary:
        "[TEST-1] Verification Protocol VP-101: Gravimetric Micro-Dose Accuracy Bench Test",
      description:
        "IEC 62304 Software System Verification: Execute 50 automated 0.05 U, 1.0 U, and 10.0 U deliveries on calibrated micro-balance; confirm 100% of runs stay within +/- 2% tolerance and fault-injection encoder slip triggers cutoff.",
    },
    {
      id: "TEST-2",
      role: "test",
      summary:
        "[TEST-2] Verification Protocol VP-102: Bolus Ceiling & Two-Step Confirmation HIL Test",
      description:
        "IEC 62304 Software System Verification: Hardware-in-the-loop script injects bolus requests above hard limit (25.5 U) and rapid double-taps (< 500 ms); verify rejection and single-dose enforcement.",
    },
    {
      id: "TEST-3",
      role: "test",
      summary:
        "[TEST-3] Verification Protocol VP-103: Simulated Line Occlusion Alarm Latency Test",
      description:
        "IEC 62304 Software System Verification: Clamp downstream catheter on test rig at 0.5 U/hr basal rate; measure elapsed time from 18 psi threshold crossing to audible/visual occlusion alarm (< 30.0 s).",
    },
  ],
  links: [
    { fromId: "UN-1", toId: "REQ-1", typeName: "Relates" },
    { fromId: "UN-1", toId: "REQ-2", typeName: "Relates" },
    { fromId: "UN-2", toId: "REQ-3", typeName: "Relates" },
    { fromId: "UN-2", toId: "REQ-4", typeName: "Relates" },
    { fromId: "REQ-1", toId: "RISK-1", typeName: "Relates" },
    { fromId: "REQ-1", toId: "TEST-1", typeName: "Relates" },
    { fromId: "REQ-2", toId: "RISK-2", typeName: "Relates" },
    { fromId: "REQ-2", toId: "TEST-2", typeName: "Relates" },
    // Intentional Gap #1: REQ-3 links to TEST-3 only (NO linked Risk / FMEA)
    { fromId: "REQ-3", toId: "TEST-3", typeName: "Relates" },
    // Intentional Gap #2: REQ-4 links to RISK-3 only (NO linked Verification Test)
    { fromId: "REQ-4", toId: "RISK-3", typeName: "Relates" },
  ],
};
