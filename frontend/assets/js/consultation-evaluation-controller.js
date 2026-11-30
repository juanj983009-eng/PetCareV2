import { ApiRequestError } from "./api-client.js";
import { applyDemoPatientPortrait } from "./demo-patient-portraits.js";
import { registerRemoteSelectSearch } from "./custom-controls.js";
import { showToast } from "./notifications-toast.js";
import { getLocale } from "./i18n.js";

const CONSULTATION_READ = "CONSULTATION_READ";
const CONSULTATION_UPDATE = "CONSULTATION_UPDATE";
const CONSULTATION_FINALIZE = "CONSULTATION_FINALIZE";
const CLINICAL_ADDENDUM_CREATE = "CLINICAL_ADDENDUM_CREATE";

export function createConsultationEvaluationController({
  document,
  client,
  onBackToAppointments
}) {
  const elements = findElements(document);
  if (!elements) {
    return {
      sessionReady: () => {},
      sessionEnded: () => {},
      openEvaluation: () => {}
    };
  }

  const avatarFallback = elements.contextAvatar ? [...elements.contextAvatar.childNodes].map(node => node.cloneNode(true)) : [];
  let canRead = false;
  let canUpdate = false;
  let canFinalize = false;
  let canCreateAddendum = false;
  let currentAddendums = [];
  let isSavingAddendum = false;
  let currentUserId = null;
  let currentConsultationId = null;
  let currentConsultation = null;
  let currentPatientProfile = null;
  let isSaving = false;
  let isFinalizing = false;
  let initialFormSnapshot = null;
  let activeRequestId = 0;
  let sessionEpoch = 0;
  let currentDiagnoses = [];
  let isSavingDiagnosis = false;
  let editingDiagnosisId = null;
  let diagnosisInitialDraft = null;
  let lastDiagnosisTriggerElement = null;
  let currentPrescriptions = [];
  let isSavingPrescription = false;
  let currentPrescriptionIdempotencyKey = null;
  let activeBackHandler = null;
  let isReadOnly = false;
  let catalogProducts = [];
  let catalogTotalPages = 1;
  let catalogTotalElements = 0;
  let isLoadingProducts = false;
  let catalogProductsLoaded = false;
  let catalogProductsError = null;
  let prescriptionItemSequence = 0;

  // Event Listeners
  elements.backButton?.addEventListener("click", handleBack);
  elements.cancelButton?.addEventListener("click", handleBack);
  elements.finalizeButton?.addEventListener("click", handleOpenFinalizeDialog);
  elements.finalizeCancelButton?.addEventListener("click", handleCloseFinalizeDialog);
  elements.finalizeConfirmButton?.addEventListener("click", handleFinalizeSubmit);
  elements.finalizeDialog?.addEventListener("cancel", handleNativeDialogCancel);
  elements.form?.addEventListener("submit", handleSubmit);
  elements.reasonInput?.addEventListener("input", updateReasonCounter);
  elements.addendumAddButton?.addEventListener("click", openAddendumDialog);
  elements.addendumDialogCloseButton?.addEventListener("click", closeAddendumDialog);
  elements.addendumCancelButton?.addEventListener("click", closeAddendumDialog);
  elements.addendumContentInput?.addEventListener("input", () => {
    if (elements.addendumContentCounter) {
      elements.addendumContentCounter.textContent = `${elements.addendumContentInput.value.length} / 4000`;
    }
  });
  elements.addendumForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    handleAddendumSubmit();
  });

  const evaluationInputs = [
    elements.reasonInput,
    elements.anamnesisInput,
    elements.physicalExamInput,
    elements.temperatureInput,
    elements.weightInput,
    elements.heartRateInput,
    elements.respiratoryRateInput,
    elements.crtInput,
    elements.mucousInput,
    elements.observationsInput
  ];
  for (const input of evaluationInputs) {
    input?.addEventListener("input", handleEvaluationInputChange);
    input?.addEventListener("change", handleEvaluationInputChange);
  }

  elements.diagnosisAddButton?.addEventListener("click", handleOpenAddDiagnosis);
  elements.diagnosisCancelButton?.addEventListener("click", handleCloseDiagnosisForm);
  elements.diagnosisDialog?.addEventListener("cancel", handleDiagnosisDialogCancel);
  elements.diagnosisDialogCloseButton?.addEventListener("click", handleRequestCloseDiagnosisDialog);
  elements.diagnosisDiscardStayButton?.addEventListener("click", hideDiagnosisDiscardConfirm);
  elements.diagnosisDiscardConfirmButton?.addEventListener("click", handleCloseDiagnosisForm);
  elements.diagnosisForm?.addEventListener("submit", handleDiagnosisSubmit);
  elements.diagnosisDescriptionInput?.addEventListener("input", updateDiagnosisDescriptionCounter);
  elements.diagnosesRetryButton?.addEventListener("click", handleRetryDiagnoses);
  elements.prescriptionAddButton?.addEventListener("click", handleOpenPrescriptionForm);
  elements.prescriptionCancelButton?.addEventListener("click", handleClosePrescriptionForm);
  elements.prescriptionDialog?.addEventListener("cancel", handlePrescriptionDialogCancel);
  elements.prescriptionDialogCloseButton?.addEventListener("click", handleRequestClosePrescriptionDialog);
  elements.prescriptionDiscardStayButton?.addEventListener("click", hidePrescriptionDiscardConfirm);
  elements.prescriptionDiscardConfirmButton?.addEventListener("click", handleClosePrescriptionForm);
  elements.prescriptionForm?.addEventListener("submit", handlePrescriptionSubmit);
  elements.prescriptionAddItemRowButton?.addEventListener("click", handleAddPrescriptionItemRow);
  elements.prescriptionGeneralInstructions?.addEventListener("input", updatePrescriptionInstructionsCounter);
  elements.prescriptionsRetryButton?.addEventListener("click", handleRetryPrescriptions);
  if (elements.prescriptionGeneralInstructions && elements.prescriptionInstructionsCounter && !elements.prescriptionGeneralInstructions.hasAttribute("aria-describedby")) {
    elements.prescriptionGeneralInstructions.setAttribute("aria-describedby", "prescription-instructions-counter");
  }

  function handleEvaluationInputChange() {
    updateFinalizeButtonState();
  }

  function handleNativeDialogCancel(event) {
    if (isFinalizing) {
      event.preventDefault();
      return;
    }
    handleCloseFinalizeDialog();
  }

  function sessionReady(identity) {
    sessionEpoch++;
    const authorities = new Set(Array.isArray(identity?.authorities) ? identity.authorities : []);
    canRead = authorities.has(CONSULTATION_READ);
    canUpdate = authorities.has(CONSULTATION_UPDATE);
    canFinalize = authorities.has(CONSULTATION_FINALIZE);
    canCreateAddendum = authorities.has(CLINICAL_ADDENDUM_CREATE);
    currentUserId = typeof identity?.userId === "string" && identity.userId.trim()
      ? identity.userId.trim()
      : null;
  }

  function sessionEnded() {
    sessionEpoch++;
    activeRequestId++;
    canRead = false;
    canUpdate = false;
    canFinalize = false;
    canCreateAddendum = false;
    isFinalizing = false;
    isSavingAddendum = false;
    currentAddendums = [];
    closeAddendumDialog();
    renderAddendums([]);
    isReadOnly = false;
    activeBackHandler = null;
    initialFormSnapshot = null;
    currentUserId = null;
    currentConsultationId = null;
    currentConsultation = null;
    closeFinalizeDialog();
    setSavingState(false);
    setSavingDiagnosisState(false);
    setSavingPrescriptionState(false);
    resetForm();
    resetContext();
    resetPatientAlerts();
    resetDiagnosisForm();
    resetDiagnosisAlerts();
    resetPrescriptionForm();
    resetPrescriptionAlerts();
    currentDiagnoses = [];
    editingDiagnosisId = null;
    diagnosisInitialDraft = null;
    lastDiagnosisTriggerElement = null;
    currentPrescriptions = [];
    catalogProducts = [];
    catalogTotalPages = 1;
    catalogTotalElements = 0;
    isLoadingProducts = false;
    catalogProductsLoaded = false;
    catalogProductsError = null;
    prescriptionItemSequence = 0;
    renderDiagnoses([]);
    renderPrescriptions([]);
    setFormEditable(false);
    resetAlerts();
    if (elements.view) {
      elements.view.hidden = true;
    }
  }

  function resetForm() {
    if (elements.consultationIdInput) elements.consultationIdInput.value = "";
    if (elements.reasonInput) elements.reasonInput.value = "";
    if (elements.reasonCounter) elements.reasonCounter.textContent = "0 / 500";
    if (elements.anamnesisInput) elements.anamnesisInput.value = "";
    if (elements.physicalExamInput) elements.physicalExamInput.value = "";
    if (elements.temperatureInput) elements.temperatureInput.value = "";
    if (elements.weightInput) elements.weightInput.value = "";
    if (elements.heartRateInput) elements.heartRateInput.value = "";
    if (elements.respiratoryRateInput) elements.respiratoryRateInput.value = "";
    if (elements.crtInput) elements.crtInput.value = "";
    if (elements.mucousInput) elements.mucousInput.value = "";
    if (elements.observationsInput) elements.observationsInput.value = "";
    clearValidationErrors();
  }

  function resetContext() {
    currentPatientProfile = null;
    if (elements.contextAvatar) elements.contextAvatar.replaceChildren(...avatarFallback.map(node => node.cloneNode(true)));
    if (elements.contextPatient) elements.contextPatient.textContent = "—";
    if (elements.contextVeterinarian) elements.contextVeterinarian.textContent = "—";
    if (elements.contextBranch) elements.contextBranch.textContent = "—";
    if (elements.contextStatus) {
      elements.contextStatus.textContent = "BORRADOR";
      elements.contextStatus.className = "badge bg-secondary";
    }
    if (elements.contextSubmeta) {
      elements.contextSubmeta.textContent = "";
      elements.contextSubmeta.hidden = true;
    }
    resetPatientAlerts();
  }

  function resetPatientAlerts() {
    if (elements.medicalAlertsBanner) elements.medicalAlertsBanner.hidden = true;
    if (elements.allergiesRow) elements.allergiesRow.hidden = true;
    if (elements.allergiesValue) elements.allergiesValue.textContent = "";
    if (elements.alertsRow) elements.alertsRow.hidden = true;
    if (elements.alertsValue) elements.alertsValue.textContent = "";
    if (elements.noAlerts) elements.noAlerts.hidden = true;
  }

  function renderPatientAlerts(medicalRecord, forPatientId) {
    if (!elements.medicalAlertsBanner && !elements.noAlerts) return;
    if (!currentConsultation || currentConsultation.patientId !== forPatientId) {
      resetPatientAlerts();
      return;
    }
    const allergies = (medicalRecord?.allergies || "").trim();
    const alerts = (medicalRecord?.medicalAlerts || "").trim();
    const hasAlerts = allergies.length > 0 || alerts.length > 0;

    if (elements.medicalAlertsBanner) {
      elements.medicalAlertsBanner.hidden = !hasAlerts;
    }
    if (elements.allergiesRow) {
      elements.allergiesRow.hidden = allergies.length === 0;
    }
    if (elements.allergiesValue) {
      elements.allergiesValue.textContent = allergies;
    }
    if (elements.alertsRow) {
      elements.alertsRow.hidden = alerts.length === 0;
    }
    if (elements.alertsValue) {
      elements.alertsValue.textContent = alerts;
    }
    if (elements.noAlerts) {
      elements.noAlerts.hidden = hasAlerts;
    }
  }

  async function openEvaluation(consultationId, options = {}) {
    if (!consultationId) return;
    const requestId = ++activeRequestId;
    currentConsultationId = null;
    currentConsultation = null;
    initialFormSnapshot = null;
    isFinalizing = false;
    closeFinalizeDialog();
    setFinalizingState(false);
    activeBackHandler = typeof options?.onBack === "function" ? options.onBack : null;
    isReadOnly = options?.readOnly === true;
    if (elements.backButton) {
      elements.backButton.textContent = typeof options?.onBack === "function"
        ? "← Volver al expediente"
        : "← Volver a la agenda";
    }

    showOnlyEvaluationView();
    resetAlerts();
    clearValidationErrors();
    resetForm();
    resetContext();
    resetPatientAlerts();
    resetDiagnosisForm();
    resetDiagnosisAlerts();
    resetPrescriptionForm();
    resetPrescriptionAlerts();
    currentDiagnoses = [];
    editingDiagnosisId = null;
    diagnosisInitialDraft = null;
    lastDiagnosisTriggerElement = null;
    currentPrescriptions = [];
    catalogProducts = [];
    catalogTotalPages = 1;
    catalogTotalElements = 0;
    isLoadingProducts = false;
    catalogProductsLoaded = false;
    catalogProductsError = null;
    prescriptionItemSequence = 0;
    if (elements.diagnosisAddButton) elements.diagnosisAddButton.hidden = true;
    if (elements.prescriptionAddButton) elements.prescriptionAddButton.hidden = true;
    if (elements.finalizeButton) {
      elements.finalizeButton.hidden = true;
      elements.finalizeButton.disabled = true;
    }
    setSavingState(false);
    setSavingDiagnosisState(false);
    setSavingPrescriptionState(false);
    setFormEditable(false);

    if (!canRead) {
      setViewState("forbidden");
      return;
    }

    setViewState("loading");

    try {
      const consultation = await client.requestJson(`/api/v1/consultations/${encodeURIComponent(consultationId)}`);
      if (requestId !== activeRequestId) return;

      currentConsultationId = consultationId;
      currentConsultation = consultation;
      currentPatientProfile = (consultation.patientId && options?.patientProfile?.id === consultation.patientId)
        ? options.patientProfile
        : null;
      populateContext(consultation, currentPatientProfile);
      populateForm(consultation);
      initialFormSnapshot = buildSnapshotFromConsultation(consultation);

      if (consultation.patientId && options?.patientProfile) {
        if (options.patientProfile.id === consultation.patientId) {
          renderPatientAlerts(options.patientProfile.medicalRecord || options.patientProfile, consultation.patientId);
        } else {
          resetPatientAlerts();
          if (elements.noAlerts) elements.noAlerts.hidden = false;
        }
      } else if (consultation.patientId && options?.medicalAlerts) {
        renderPatientAlerts(options.medicalAlerts, consultation.patientId);
      } else {
        resetPatientAlerts();
      }

      const isEditable = !isReadOnly && canUpdate && consultation.status === "BORRADOR";
      setFormEditable(isEditable);
      updateFinalizeButtonState();
      setViewState("content");
      if (Array.isArray(consultation.diagnoses)) {
        currentDiagnoses = consultation.diagnoses;
        renderDiagnoses(currentDiagnoses);
        if (elements.diagnosisAddButton) {
          elements.diagnosisAddButton.hidden = !isEditable;
        }
      } else {
        await loadDiagnoses(consultationId, requestId);
      }

      const isVetAssigned = !consultation.veterinarianId || !currentUserId || consultation.veterinarianId === currentUserId;
      if (Array.isArray(consultation.prescriptions)) {
        currentPrescriptions = consultation.prescriptions;
        renderPrescriptions(currentPrescriptions);
        if (elements.prescriptionAddButton) {
          elements.prescriptionAddButton.hidden = !(isEditable && isVetAssigned);
        }
      } else if (consultation.prescriptions === null) {
        await loadPrescriptions(consultationId, requestId);
      } else {
        currentPrescriptions = [];
        renderPrescriptions([]);
        if (elements.prescriptionAddButton) {
          elements.prescriptionAddButton.hidden = !(isEditable && isVetAssigned);
        }
      }

      currentAddendums = Array.isArray(consultation.addendums) ? consultation.addendums : [];
      renderAddendums(currentAddendums);
      if (elements.addendumAddButton) {
        elements.addendumAddButton.hidden = !(canCreateAddendum && consultation.status === "FINALIZADA");
      }

      if (isReadOnly) {
        if (elements.saveButton) elements.saveButton.hidden = true;
        if (elements.finalizeButton) {
          elements.finalizeButton.hidden = true;
          elements.finalizeButton.disabled = true;
        }
        if (elements.diagnosisAddButton) elements.diagnosisAddButton.hidden = true;
        if (elements.prescriptionAddButton) elements.prescriptionAddButton.hidden = true;
        setFormEditable(false);
      } else if (isEditable) {
        elements.reasonInput?.focus({ preventScroll: true });
      }
    } catch (error) {
      if (requestId !== activeRequestId) return;

      currentConsultationId = null;
      currentConsultation = null;
      resetForm();
      resetContext();
      setFormEditable(false);

      if (error instanceof ApiRequestError && error.status === 403) {
        setViewState("forbidden");
      } else if (error instanceof ApiRequestError && error.status === 404) {
        setViewState("not-found");
      } else {
        const message = (error instanceof ApiRequestError && error.message)
          ? error.message
          : "No fue posible cargar los datos de la consulta clínica.";
        const correlationSuffix = (error instanceof ApiRequestError && error.correlationId)
          ? ` (ID de correlación: ${error.correlationId})`
          : "";
        showError(message, correlationSuffix);
        setViewState("error");
      }
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isReadOnly || !currentConsultationId || !currentConsultation || isSaving) return;
    if (!canUpdate || currentConsultation.status !== "BORRADOR") return;

    resetAlerts();
    clearValidationErrors();

    const validationErrors = validateForm();
    if (validationErrors.length > 0) {
      const firstInvalidField = validationErrors[0].element;
      showValidationSummary("Por favor corrige los campos indicados antes de guardar la evaluación.");
      firstInvalidField?.focus({ preventScroll: true });
      return;
    }

    const payload = buildPayload();
    const submissionRequestId = activeRequestId;
    const targetConsultationId = currentConsultationId;
    setSavingState(true);

    try {
      const updated = await client.requestJson(`/api/v1/consultations/${encodeURIComponent(targetConsultationId)}/evaluation`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });
      if (submissionRequestId !== activeRequestId || targetConsultationId !== currentConsultationId) {
        return;
      }
      currentConsultation = updated;
      initialFormSnapshot = buildSnapshotFromConsultation(updated);
      populateContext(updated);
      updateFinalizeButtonState();
      showNotice("Evaluación clínica guardada correctamente en borrador.");
      elements.notice?.focus({ preventScroll: true });
    } catch (error) {
      if (submissionRequestId !== activeRequestId || targetConsultationId !== currentConsultationId) {
        return;
      }

      // Form values are intentionally preserved on error
      const message = (error instanceof ApiRequestError && error.message)
        ? error.message
        : "No fue posible guardar la evaluación clínica.";
      const correlationSuffix = (error instanceof ApiRequestError && error.correlationId)
        ? ` (ID de correlación: ${error.correlationId})`
        : "";

      if (error instanceof ApiRequestError && error.status === 409) {
        if (currentConsultation) {
          currentConsultation.status = "CONFLICTO";
        }
        setFormEditable(false);
        showError(message, correlationSuffix);
        elements.error?.focus({ preventScroll: true });
        return;
      }

      if (error instanceof ApiRequestError && Array.isArray(error.fieldErrors) && error.fieldErrors.length > 0) {
        let firstFieldToFocus = null;
        for (const fe of error.fieldErrors) {
          const fieldEl = getFieldElementByName(fe.field);
          if (fieldEl) {
            fieldEl.setAttribute("aria-invalid", "true");
            if (!firstFieldToFocus) firstFieldToFocus = fieldEl;
          }
        }
        showValidationSummary(message + correlationSuffix);
        firstFieldToFocus?.focus({ preventScroll: true });
      } else {
        showError(message, correlationSuffix);
        elements.error?.focus({ preventScroll: true });
      }
    } finally {
      if (submissionRequestId === activeRequestId && targetConsultationId === currentConsultationId) {
        setSavingState(false);
        updateFinalizeButtonState();
      }
    }
  }

  function validateForm() {
    const invalidFields = [];

    // Reason is mandatory
    const reasonVal = elements.reasonInput?.value.trim() ?? "";
    if (!reasonVal) {
      elements.reasonInput?.setAttribute("aria-invalid", "true");
      invalidFields.push({ element: elements.reasonInput, field: "reason" });
    }

    // Temperature (30.0 - 45.0)
    const tempVal = elements.temperatureInput?.value.trim() ?? "";
    if (tempVal) {
      const num = Number(tempVal);
      if (isNaN(num) || num < 30.0 || num > 45.0) {
        elements.temperatureInput?.setAttribute("aria-invalid", "true");
        invalidFields.push({ element: elements.temperatureInput, field: "temperature" });
      }
    }

    // Weight (0.01 - 500.0)
    const weightVal = elements.weightInput?.value.trim() ?? "";
    if (weightVal) {
      const num = Number(weightVal);
      if (isNaN(num) || num <= 0 || num > 500.0) {
        elements.weightInput?.setAttribute("aria-invalid", "true");
        invalidFields.push({ element: elements.weightInput, field: "weight" });
      }
    }

    // Heart Rate (20 - 400)
    const hrVal = elements.heartRateInput?.value.trim() ?? "";
    if (hrVal) {
      const num = Number(hrVal);
      if (isNaN(num) || !Number.isInteger(num) || num < 20 || num > 400) {
        elements.heartRateInput?.setAttribute("aria-invalid", "true");
        invalidFields.push({ element: elements.heartRateInput, field: "heartRate" });
      }
    }

    // Respiratory Rate (5 - 200)
    const rrVal = elements.respiratoryRateInput?.value.trim() ?? "";
    if (rrVal) {
      const num = Number(rrVal);
      if (isNaN(num) || !Number.isInteger(num) || num < 5 || num > 200) {
        elements.respiratoryRateInput?.setAttribute("aria-invalid", "true");
        invalidFields.push({ element: elements.respiratoryRateInput, field: "respiratoryRate" });
      }
    }

    // CRT (0.1 - 10.0)
    const crtVal = elements.crtInput?.value.trim() ?? "";
    if (crtVal) {
      const num = Number(crtVal);
      if (isNaN(num) || num < 0.1 || num > 10.0) {
        elements.crtInput?.setAttribute("aria-invalid", "true");
        invalidFields.push({ element: elements.crtInput, field: "crt" });
      }
    }

    return invalidFields;
  }

  function buildPayload() {
    const reason = elements.reasonInput?.value.trim();
    const anamnesis = elements.anamnesisInput?.value.trim() || null;
    const physicalExam = elements.physicalExamInput?.value.trim() || null;
    const observations = elements.observationsInput?.value.trim() || null;

    let vitalSigns = null;
    const temp = elements.temperatureInput?.value.trim();
    const weight = elements.weightInput?.value.trim();
    const hr = elements.heartRateInput?.value.trim();
    const rr = elements.respiratoryRateInput?.value.trim();
    const crt = elements.crtInput?.value.trim();
    const mucous = elements.mucousInput?.value.trim();

    if (temp || weight || hr || rr || crt || mucous) {
      vitalSigns = {
        temperatureCelsius: temp ? Number(temp) : null,
        weightKg: weight ? Number(weight) : null,
        heartRateBpm: hr ? parseInt(hr, 10) : null,
        respiratoryRateBpm: rr ? parseInt(rr, 10) : null,
        capillaryRefillTimeSeconds: crt ? Number(crt) : null,
        mucousMembranes: mucous || null
      };
    }

    const variableDetails = (currentConsultation?.clinicalDetails?.variableDetails)
      ? currentConsultation.clinicalDetails.variableDetails
      : null;

    return {
      reason,
      anamnesis,
      physicalExam,
      vitalSigns,
      observations,
      variableDetails
    };
  }

  function formatContextDate(rawDate) {
    if (!rawDate) return "";
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) return "";
    return parsed.toLocaleDateString(getLocale(), {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  }

  function populateContext(consultation, patientProfile = currentPatientProfile) {
    if (elements.contextAvatar) {
      elements.contextAvatar.replaceChildren(...avatarFallback.map(node => node.cloneNode(true)));
      applyDemoPatientPortrait(elements.contextAvatar, consultation.patientId);
    }
    if (elements.contextPatient) {
      elements.contextPatient.textContent = consultation.patientName || "—";
    }
    if (elements.contextVeterinarian) {
      elements.contextVeterinarian.textContent = consultation.veterinarianFullName || "—";
    }
    if (elements.contextBranch) {
      elements.contextBranch.textContent = consultation.branchName || "—";
    }
    if (elements.contextStatus) {
      elements.contextStatus.textContent = consultation.status || "BORRADOR";
      elements.contextStatus.className = consultation.status === "BORRADOR"
        ? "badge bg-secondary"
        : "badge bg-success";
    }
    if (elements.contextSubmeta) {
      const speciesMap = { CANINO: "Canino", FELINO: "Felino", AVE: "Ave", OTRO: "Otro" };
      const rawSpecies = patientProfile?.species || consultation.patientSpecies || consultation.species || "";
      const speciesLabel = speciesMap[String(rawSpecies).toUpperCase()] || (rawSpecies ? String(rawSpecies).trim() : "");
      const breedLabel = (patientProfile?.breed || consultation.patientBreed || consultation.breed || "").trim();
      const dateLabel = formatContextDate(consultation.startedAt || consultation.scheduledAt || consultation.createdAt);
      const parts = [speciesLabel, breedLabel, dateLabel].filter(Boolean);
      elements.contextSubmeta.textContent = parts.join(" · ");
      elements.contextSubmeta.hidden = parts.length === 0;
    }
  }

  function populateForm(consultation) {
    if (elements.consultationIdInput) {
      elements.consultationIdInput.value = consultation.id;
    }
    if (elements.reasonInput) {
      elements.reasonInput.value = consultation.reason || "";
      updateReasonCounter();
    }
    if (elements.anamnesisInput) {
      elements.anamnesisInput.value = consultation.anamnesis || "";
    }
    if (elements.physicalExamInput) {
      elements.physicalExamInput.value = consultation.physicalExam || "";
    }

    const signs = consultation.vitalSigns || consultation.clinicalDetails?.vitalSigns;
    if (elements.temperatureInput) {
      elements.temperatureInput.value = signs?.temperatureCelsius ?? "";
    }
    if (elements.weightInput) {
      elements.weightInput.value = signs?.weightKg ?? "";
    }
    if (elements.heartRateInput) {
      elements.heartRateInput.value = signs?.heartRateBpm ?? "";
    }
    if (elements.respiratoryRateInput) {
      elements.respiratoryRateInput.value = signs?.respiratoryRateBpm ?? "";
    }
    if (elements.crtInput) {
      elements.crtInput.value = signs?.capillaryRefillTimeSeconds ?? "";
    }
    if (elements.mucousInput) {
      elements.mucousInput.value = signs?.mucousMembranes ?? "";
    }

    if (elements.observationsInput) {
      elements.observationsInput.value = consultation.clinicalDetails?.observations || "";
    }
  }

  function setFormEditable(isEditable) {
    const canEdit = !isReadOnly && Boolean(isEditable);
    const inputs = [
      elements.reasonInput,
      elements.anamnesisInput,
      elements.physicalExamInput,
      elements.temperatureInput,
      elements.weightInput,
      elements.heartRateInput,
      elements.respiratoryRateInput,
      elements.crtInput,
      elements.mucousInput,
      elements.observationsInput
    ];
    for (const input of inputs) {
      if (input) {
        input.disabled = !canEdit;
      }
    }
    if (elements.saveButton) {
      elements.saveButton.disabled = !canEdit;
      elements.saveButton.hidden = !canEdit;
    }
    updateFinalizeButtonState();
    if (elements.diagnosisAddButton) {
      elements.diagnosisAddButton.hidden = !canEdit;
    }
    if (elements.prescriptionAddButton) {
      const isVetAssigned = !currentConsultation?.veterinarianId || !currentUserId || currentConsultation.veterinarianId === currentUserId;
      elements.prescriptionAddButton.hidden = !(canEdit && isVetAssigned);
    }
  }

  function updateFinalizeButtonState() {
    if (!elements.finalizeButton) return;
    if (isReadOnly) {
      elements.finalizeButton.hidden = true;
      elements.finalizeButton.disabled = true;
      return;
    }
    const isVetAssigned = !currentConsultation?.veterinarianId || !currentUserId || currentConsultation.veterinarianId === currentUserId;
    const isEditable = !isReadOnly && canUpdate && currentConsultation?.status === "BORRADOR";
    const canFinalizeNow = isEditable && canFinalize && isVetAssigned;
    elements.finalizeButton.hidden = !canFinalizeNow;
    const hasUnsavedChanges = hasPendingChanges();
    const isAnyOpBusy = isSaving || isFinalizing || isSavingDiagnosis || isSavingPrescription;
    elements.finalizeButton.disabled = !canFinalizeNow || hasUnsavedChanges || isAnyOpBusy;
  }

  function setSavingState(saving) {
    isSaving = saving;
    if (elements.saveButton) {
      const isEditable = !isReadOnly && canUpdate && currentConsultation?.status === "BORRADOR";
      elements.saveButton.disabled = saving || !isEditable;
      elements.saveButton.hidden = !isEditable;
      elements.saveButton.setAttribute("aria-busy", String(saving));
    }
    if (elements.saveSpinner) {
      elements.saveSpinner.hidden = !saving;
    }
    if (elements.saveLabel) {
      elements.saveLabel.textContent = saving ? "Guardando..." : "Guardar evaluación";
    }
    updateFinalizeButtonState();
  }

  function setFinalizingState(finalizing) {
    isFinalizing = finalizing;
    updateFinalizeButtonState();
    if (elements.finalizeSpinner) {
      elements.finalizeSpinner.hidden = !finalizing;
    }
    if (elements.finalizeLabel) {
      elements.finalizeLabel.textContent = finalizing ? "Finalizando..." : "Finalizar consulta";
    }
    if (elements.finalizeConfirmButton) {
      elements.finalizeConfirmButton.disabled = finalizing;
      elements.finalizeConfirmButton.setAttribute("aria-busy", String(finalizing));
    }
    if (elements.finalizeConfirmSpinner) {
      elements.finalizeConfirmSpinner.hidden = !finalizing;
    }
    if (elements.finalizeConfirmLabel) {
      elements.finalizeConfirmLabel.textContent = finalizing ? "Finalizando..." : "Confirmar y finalizar";
    }
    if (elements.finalizeCancelButton) {
      elements.finalizeCancelButton.disabled = finalizing;
    }
    if (elements.saveButton) {
      elements.saveButton.disabled = finalizing || isSaving || currentConsultation?.status !== "BORRADOR";
    }
  }

  function buildSnapshotFromConsultation(consultation) {
    if (!consultation) return null;
    const signs = consultation.vitalSigns || consultation.clinicalDetails?.vitalSigns || {};
    const obs = consultation.observations || consultation.clinicalDetails?.observations || "";
    return JSON.stringify({
      reason: (consultation.reason || "").trim(),
      anamnesis: (consultation.anamnesis || "").trim(),
      physicalExam: (consultation.physicalExam || "").trim(),
      temperature: signs.temperatureCelsius != null && !isNaN(signs.temperatureCelsius) ? String(Number(signs.temperatureCelsius)) : "",
      weight: signs.weightKg != null && !isNaN(signs.weightKg) ? String(Number(signs.weightKg)) : "",
      heartRate: signs.heartRateBpm != null && !isNaN(signs.heartRateBpm) ? String(parseInt(signs.heartRateBpm, 10)) : "",
      respiratoryRate: signs.respiratoryRateBpm != null && !isNaN(signs.respiratoryRateBpm) ? String(parseInt(signs.respiratoryRateBpm, 10)) : "",
      crt: signs.capillaryRefillTimeSeconds != null && !isNaN(signs.capillaryRefillTimeSeconds) ? String(Number(signs.capillaryRefillTimeSeconds)) : "",
      mucousMembranes: (signs.mucousMembranes || "").trim(),
      observations: (obs || "").trim()
    });
  }

  function getCurrentEvaluationFormSnapshot() {
    const temp = (elements.temperatureInput?.value || "").trim();
    const weight = (elements.weightInput?.value || "").trim();
    const hr = (elements.heartRateInput?.value || "").trim();
    const rr = (elements.respiratoryRateInput?.value || "").trim();
    const crt = (elements.crtInput?.value || "").trim();

    return JSON.stringify({
      reason: (elements.reasonInput?.value || "").trim(),
      anamnesis: (elements.anamnesisInput?.value || "").trim(),
      physicalExam: (elements.physicalExamInput?.value || "").trim(),
      temperature: temp && !isNaN(temp) ? String(Number(temp)) : "",
      weight: weight && !isNaN(weight) ? String(Number(weight)) : "",
      heartRate: hr && !isNaN(hr) ? String(parseInt(hr, 10)) : "",
      respiratoryRate: rr && !isNaN(rr) ? String(parseInt(rr, 10)) : "",
      crt: crt && !isNaN(crt) ? String(Number(crt)) : "",
      mucousMembranes: (elements.mucousInput?.value || "").trim(),
      observations: (elements.observationsInput?.value || "").trim()
    });
  }

  function hasPendingChanges() {
    if (initialFormSnapshot !== null && getCurrentEvaluationFormSnapshot() !== initialFormSnapshot) {
      return true;
    }
    if (elements.diagnosisForm && !elements.diagnosisForm.hidden) {
      return true;
    }
    if (elements.prescriptionForm && !elements.prescriptionForm.hidden) {
      return true;
    }
    return false;
  }

  function handleOpenFinalizeDialog() {
    if (isReadOnly || !canFinalize || !currentConsultationId || isFinalizing) return;
    if (currentConsultation?.status !== "BORRADOR") return;

    resetAlerts();
    if (isSaving || isSavingDiagnosis || isSavingPrescription) {
      showValidationSummary("Hay una operación clínica en curso. Por favor espera a que finalice antes de cerrar la consulta.");
      elements.validationSummary?.focus({ preventScroll: true });
      return;
    }
    if (hasPendingChanges()) {
      showValidationSummary(
        "Tienes modificaciones clínicas sin guardar en la evaluación, diagnósticos o prescripción. Por favor guarda o descarta los cambios pendientes antes de finalizar la consulta."
      );
      elements.validationSummary?.focus({ preventScroll: true });
      return;
    }

    hideFinalizeDialogError();
    if (typeof elements.finalizeDialog?.showModal === "function") {
      try {
        elements.finalizeDialog.showModal();
      } catch (_) {
        if (elements.finalizeDialog) {
          elements.finalizeDialog.hidden = false;
          elements.finalizeDialog.setAttribute("open", "");
        }
      }
    } else if (elements.finalizeDialog) {
      elements.finalizeDialog.hidden = false;
      elements.finalizeDialog.setAttribute("open", "");
    }
  }

  function handleCloseFinalizeDialog() {
    if (isFinalizing) return;
    closeFinalizeDialog();
    elements.finalizeButton?.focus({ preventScroll: true });
  }

  function closeFinalizeDialog() {
    hideFinalizeDialogError();
    if (typeof elements.finalizeDialog?.close === "function") {
      try {
        elements.finalizeDialog.close();
      } catch (_) {}
    } else if (elements.finalizeDialog) {
      elements.finalizeDialog.hidden = true;
      elements.finalizeDialog.removeAttribute("open");
    }
  }

  function hideFinalizeDialogError() {
    if (elements.finalizeDialogError) {
      elements.finalizeDialogError.hidden = true;
    }
    if (elements.finalizeDialogErrorMessage) {
      elements.finalizeDialogErrorMessage.textContent = "";
    }
  }

  function showFinalizeDialogError(error) {
    if (!elements.finalizeDialogError) return;
    const message = (error instanceof ApiRequestError && error.message)
      ? error.message
      : "No fue posible finalizar la consulta clínica.";
    const correlationSuffix = (error instanceof ApiRequestError && error.correlationId)
      ? ` (ID de correlación: ${error.correlationId})`
      : "";
    if (elements.finalizeDialogErrorMessage) {
      elements.finalizeDialogErrorMessage.textContent = `${message}${correlationSuffix}`;
    }
    elements.finalizeDialogError.hidden = false;
    elements.finalizeDialogError.focus({ preventScroll: true });
  }

  async function handleFinalizeSubmit() {
    if (isReadOnly || isFinalizing || !currentConsultationId || !currentConsultation) return;
    if (!canFinalize || currentConsultation.status !== "BORRADOR") return;

    if (isSaving || isSavingDiagnosis || isSavingPrescription) {
      showFinalizeDialogError(new ApiRequestError({
        message: "Hay una operación clínica en curso. Por favor espera a que finalice.",
        status: 400
      }));
      return;
    }

    if (hasPendingChanges()) {
      showFinalizeDialogError(new ApiRequestError({
        message: "Tienes modificaciones clínicas sin guardar en la evaluación, diagnósticos o prescripción. Por favor guarda o descarta los cambios pendientes antes de finalizar la consulta.",
        status: 400
      }));
      return;
    }

    const requestId = activeRequestId;
    const targetConsultationId = currentConsultationId;
    setFinalizingState(true);
    hideFinalizeDialogError();

    try {
      const updated = await client.requestJson(
        `/api/v1/consultations/${encodeURIComponent(targetConsultationId)}/finalize`,
        { method: "POST" }
      );
      if (requestId !== activeRequestId || targetConsultationId !== currentConsultationId) {
        return;
      }
      currentConsultation = updated;
      closeFinalizeDialog();
      populateContext(updated);
      populateForm(updated);
      initialFormSnapshot = buildSnapshotFromConsultation(updated);
      setFormEditable(false);
      if (Array.isArray(updated.diagnoses)) {
        currentDiagnoses = updated.diagnoses;
        renderDiagnoses(currentDiagnoses);
      }
      if (Array.isArray(updated.prescriptions)) {
        currentPrescriptions = updated.prescriptions;
        renderPrescriptions(currentPrescriptions);
      }
      currentAddendums = Array.isArray(updated.addendums) ? updated.addendums : [];
      renderAddendums(currentAddendums);
      if (elements.addendumAddButton) {
        elements.addendumAddButton.hidden = !(canCreateAddendum && updated.status === "FINALIZADA");
      }
      showNotice("Consulta finalizada correctamente. El expediente clínico se encuentra en modo de solo lectura.");
      elements.notice?.focus({ preventScroll: true });
    } catch (error) {
      if (requestId !== activeRequestId || targetConsultationId !== currentConsultationId) {
        return;
      }
      showFinalizeDialogError(error);
    } finally {
      if (requestId === activeRequestId && targetConsultationId === currentConsultationId) {
        setFinalizingState(false);
      }
    }
  }

  function updateReasonCounter() {
    if (!elements.reasonCounter || !elements.reasonInput) return;
    const len = elements.reasonInput.value.length;
    elements.reasonCounter.textContent = `${len} / 500`;
  }

  function clearValidationErrors() {
    const inputs = [
      elements.reasonInput,
      elements.temperatureInput,
      elements.weightInput,
      elements.heartRateInput,
      elements.respiratoryRateInput,
      elements.crtInput,
      elements.mucousInput
    ];
    for (const input of inputs) {
      input?.removeAttribute("aria-invalid");
    }
    if (elements.validationSummary) {
      elements.validationSummary.hidden = true;
    }
  }

  function resetAlerts() {
    if (elements.notice) elements.notice.hidden = true;
    if (elements.error) elements.error.hidden = true;
    if (elements.forbidden) elements.forbidden.hidden = true;
    if (elements.notFound) elements.notFound.hidden = true;
    if (elements.validationSummary) elements.validationSummary.hidden = true;
  }

  function showNotice(message) {
    if (elements.notice) {
      elements.notice.hidden = true;
      elements.notice.textContent = "";
    }
    showToast({ variant: "success", message, document });
  }

  function showError(message, correlationSuffix = "") {
    if (!elements.error) return;
    if (elements.errorMessage) {
      elements.errorMessage.textContent = message;
    }
    if (elements.errorCorrelation) {
      if (correlationSuffix) {
        elements.errorCorrelation.textContent = correlationSuffix;
        elements.errorCorrelation.hidden = false;
      } else {
        elements.errorCorrelation.hidden = true;
      }
    }
    elements.error.hidden = false;
  }

  function showValidationSummary(message) {
    if (!elements.validationSummary) return;
    if (elements.validationMessage) {
      elements.validationMessage.textContent = message;
    }
    elements.validationSummary.hidden = false;
  }

  function setViewState(state) {
    if (elements.loadingState) elements.loadingState.hidden = state !== "loading";
    if (elements.contentContainer) elements.contentContainer.hidden = state !== "content";
    if (elements.forbidden) elements.forbidden.hidden = state !== "forbidden";
    if (elements.notFound) elements.notFound.hidden = state !== "not-found";

    if (state === "forbidden") elements.forbidden?.focus({ preventScroll: true });
    if (state === "not-found") elements.notFound?.focus({ preventScroll: true });
    if (state === "error") elements.error?.focus({ preventScroll: true });
  }

  function showOnlyEvaluationView() {
    if (elements.view) {
      elements.view.hidden = false;
    }
    for (const otherView of [
      document.querySelector("#users-view"),
      document.querySelector("#roles-view"),
      document.querySelector("#owners-view"),
      document.querySelector("#patients-view"),
      document.querySelector("#patient-profile-view"),
      document.querySelector("#appointments-view"),
      document.querySelector("#dashboard-home")
    ]) {
      if (otherView) otherView.hidden = true;
    }
  }

  function handleBack() {
    if (elements.view) {
      elements.view.hidden = true;
    }
    if (typeof activeBackHandler === "function") {
      const handler = activeBackHandler;
      activeBackHandler = null;
      handler();
    } else {
      onBackToAppointments?.();
    }
  }

  function getFieldElementByName(fieldName) {
    switch (fieldName) {
      case "reason": return elements.reasonInput;
      case "temperatureCelsius":
      case "temperature": return elements.temperatureInput;
      case "weightKg":
      case "weight": return elements.weightInput;
      case "heartRateBpm":
      case "heartRate": return elements.heartRateInput;
      case "respiratoryRateBpm":
      case "respiratoryRate": return elements.respiratoryRateInput;
      case "capillaryRefillTimeSeconds":
      case "crt": return elements.crtInput;
      case "mucousMembranes": return elements.mucousInput;
      default: return null;
    }
  }

  function destroy() {
    sessionEnded();
    elements.backButton?.removeEventListener("click", handleBack);
    elements.cancelButton?.removeEventListener("click", handleBack);
    elements.finalizeButton?.removeEventListener("click", handleOpenFinalizeDialog);
    elements.finalizeCancelButton?.removeEventListener("click", handleCloseFinalizeDialog);
    elements.finalizeConfirmButton?.removeEventListener("click", handleFinalizeSubmit);
    elements.finalizeDialog?.removeEventListener("cancel", handleNativeDialogCancel);
    elements.form?.removeEventListener("submit", handleSubmit);
    elements.reasonInput?.removeEventListener("input", updateReasonCounter);
    for (const input of evaluationInputs) {
      input?.removeEventListener("input", handleEvaluationInputChange);
      input?.removeEventListener("change", handleEvaluationInputChange);
    }
    elements.diagnosisAddButton?.removeEventListener("click", handleOpenAddDiagnosis);
    elements.diagnosisCancelButton?.removeEventListener("click", handleCloseDiagnosisForm);
    elements.diagnosisDialog?.removeEventListener("cancel", handleDiagnosisDialogCancel);
    elements.diagnosisDialogCloseButton?.removeEventListener("click", handleRequestCloseDiagnosisDialog);
    elements.diagnosisDiscardStayButton?.removeEventListener("click", hideDiagnosisDiscardConfirm);
    elements.diagnosisDiscardConfirmButton?.removeEventListener("click", handleCloseDiagnosisForm);
    elements.diagnosisForm?.removeEventListener("submit", handleDiagnosisSubmit);
    elements.diagnosisDescriptionInput?.removeEventListener("input", updateDiagnosisDescriptionCounter);
    elements.diagnosesRetryButton?.removeEventListener("click", handleRetryDiagnoses);
    elements.prescriptionAddButton?.removeEventListener("click", handleOpenPrescriptionForm);
    elements.prescriptionCancelButton?.removeEventListener("click", handleClosePrescriptionForm);
    elements.prescriptionDialog?.removeEventListener("cancel", handlePrescriptionDialogCancel);
    elements.prescriptionDialogCloseButton?.removeEventListener("click", handleRequestClosePrescriptionDialog);
    elements.prescriptionDiscardStayButton?.removeEventListener("click", hidePrescriptionDiscardConfirm);
    elements.prescriptionDiscardConfirmButton?.removeEventListener("click", handleClosePrescriptionForm);
    elements.prescriptionForm?.removeEventListener("submit", handlePrescriptionSubmit);
    elements.prescriptionAddItemRowButton?.removeEventListener("click", handleAddPrescriptionItemRow);
    elements.prescriptionGeneralInstructions?.removeEventListener("input", updatePrescriptionInstructionsCounter);
    elements.prescriptionsRetryButton?.removeEventListener("click", handleRetryPrescriptions);
  }

  function handleRetryDiagnoses() {
    if (currentConsultationId) {
      loadDiagnoses(currentConsultationId, activeRequestId);
    }
  }

  // ==========================================
  // HU-030: PRODUCTOS DEL CATÁLOGO PARA DISPENSACIÓN
  // ==========================================

  async function loadCatalogProducts(requestId, targetConsultationId = currentConsultationId, targetSessionEpoch = sessionEpoch) {
    if (!client) return;
    isLoadingProducts = true;
    catalogProductsError = null;

    if (elements.prescriptionItemsContainer) {
      const rows = elements.prescriptionItemsContainer.querySelectorAll(".pc-prescription-item-row");
      rows.forEach((rowEl) => {
        if (typeof rowEl._onCatalogInitialLoadStart === "function") {
          rowEl._onCatalogInitialLoadStart();
        }
      });
    }

    try {
      const response = await client.requestJson("/api/v1/products?active=true&page=0&size=20&sortBy=name&direction=asc");
      if (requestId !== activeRequestId || targetConsultationId !== currentConsultationId || targetSessionEpoch !== sessionEpoch) return;
      if (Array.isArray(response?.content)) {
        catalogProducts = response.content;
        catalogTotalPages = response.totalPages || 1;
        catalogTotalElements = response.totalElements || catalogProducts.length;
      } else if (Array.isArray(response?.items)) {
        catalogProducts = response.items;
        catalogTotalPages = response.totalPages || 1;
        catalogTotalElements = response.totalElements || catalogProducts.length;
      } else if (Array.isArray(response)) {
        catalogProducts = response;
        catalogTotalPages = 1;
        catalogTotalElements = response.length;
      } else {
        catalogProducts = [];
        catalogTotalPages = 1;
        catalogTotalElements = 0;
      }

      catalogProductsLoaded = true;
      catalogProductsError = null;

      if (elements.prescriptionItemsContainer) {
        const rows = elements.prescriptionItemsContainer.querySelectorAll(".pc-prescription-item-row");
        rows.forEach((rowEl) => {
          if (catalogProducts.length > 0) {
            if (typeof rowEl._syncWithCatalogInitialPage === "function") {
              rowEl._syncWithCatalogInitialPage(catalogProducts, catalogTotalPages, catalogTotalElements);
            }
          } else {
            if (typeof rowEl._onCatalogInitialLoadEmpty === "function") {
              rowEl._onCatalogInitialLoadEmpty();
            }
          }
        });
      }
    } catch (err) {
      if (requestId !== activeRequestId || targetConsultationId !== currentConsultationId || targetSessionEpoch !== sessionEpoch) return;
      catalogProducts = [];
      catalogTotalPages = 1;
      catalogTotalElements = 0;
      catalogProductsLoaded = false;
      catalogProductsError = err;

      if (elements.prescriptionItemsContainer) {
        const rows = elements.prescriptionItemsContainer.querySelectorAll(".pc-prescription-item-row");
        rows.forEach((rowEl) => {
          if (typeof rowEl._onCatalogInitialLoadError === "function") {
            rowEl._onCatalogInitialLoadError(err);
          }
        });
      }
    } finally {
      if (requestId === activeRequestId && targetConsultationId === currentConsultationId && targetSessionEpoch === sessionEpoch) {
        isLoadingProducts = false;
      }
    }
  }

  // ==========================================
  // HU-022: DIAGNÓSTICOS CLÍNICOS
  // ==========================================

  async function loadDiagnoses(consultationId, requestId) {
    if (!elements.diagnosesSection) return;
    if (elements.diagnosesLoading) elements.diagnosesLoading.hidden = false;
    if (elements.diagnosesList) elements.diagnosesList.hidden = true;
    if (elements.diagnosesEmpty) elements.diagnosesEmpty.hidden = true;
    if (elements.diagnosesLoadError) elements.diagnosesLoadError.hidden = true;

    try {
      const list = await client.requestJson(`/api/v1/consultations/${encodeURIComponent(consultationId)}/diagnoses`);
      if (requestId !== activeRequestId || consultationId !== currentConsultationId) return;

      if (!Array.isArray(list)) {
        throw new ApiRequestError({
          kind: "INVALID_RESPONSE",
          code: "INVALID_RESPONSE",
          message: "La respuesta de diagnósticos clínicos no tiene un formato de lista válido."
        });
      }

      currentDiagnoses = list;
      renderDiagnoses(currentDiagnoses);
      const isEditable = !isReadOnly && canUpdate && currentConsultation?.status === "BORRADOR";
      if (elements.diagnosisAddButton) {
        elements.diagnosisAddButton.hidden = !isEditable;
      }
    } catch (err) {
      if (requestId !== activeRequestId || consultationId !== currentConsultationId) return;
      currentDiagnoses = [];
      if (elements.diagnosesList) {
        elements.diagnosesList.replaceChildren();
        elements.diagnosesList.hidden = true;
      }
      if (elements.diagnosesEmpty) elements.diagnosesEmpty.hidden = true;
      if (elements.diagnosesCounter) elements.diagnosesCounter.textContent = "0";

      if (elements.diagnosesLoadError) {
        elements.diagnosesLoadError.hidden = false;
        if (elements.diagnosesLoadErrorMessage) {
          elements.diagnosesLoadErrorMessage.textContent =
            err instanceof ApiRequestError
              ? err.message
              : (err?.message || "No fue posible consultar los diagnósticos clínicos de la consulta.");
        }
        if (elements.diagnosesLoadErrorCorrelation) {
          const correlationId = err instanceof ApiRequestError ? err.correlationId : err?.correlationId;
          elements.diagnosesLoadErrorCorrelation.textContent = correlationId
            ? `Código de seguimiento: ${correlationId}`
            : "";
          elements.diagnosesLoadErrorCorrelation.hidden = !correlationId;
        }
        elements.diagnosesLoadError.focus?.({ preventScroll: true });
      }
    } finally {
      if (requestId === activeRequestId && consultationId === currentConsultationId) {
        if (elements.diagnosesLoading) elements.diagnosesLoading.hidden = true;
      }
    }
  }

  function renderDiagnoses(list) {
    if (!elements.diagnosesList) return;
    if (elements.diagnosesLoadError) elements.diagnosesLoadError.hidden = true;
    elements.diagnosesList.replaceChildren();
    if (elements.diagnosesCounter) {
      elements.diagnosesCounter.textContent = String(list.length);
    }
    if (list.length === 0) {
      if (elements.diagnosesEmpty) elements.diagnosesEmpty.hidden = false;
      elements.diagnosesList.hidden = true;
      return;
    }
    if (elements.diagnosesEmpty) elements.diagnosesEmpty.hidden = true;
    elements.diagnosesList.hidden = false;

    const isEditable = !isReadOnly && canUpdate && currentConsultation?.status === "BORRADOR";
    for (const diag of list) {
      const item = document.createElement("div");
      item.className = "list-group-item pc-diagnosis-item";
      item.dataset.diagnosisId = diag.id;

      const topRow = document.createElement("div");
      topRow.className = "pc-diagnosis-item-top";

      const badgesWrap = document.createElement("div");
      badgesWrap.className = "pc-diagnosis-item-badges";

      const typeBadge = document.createElement("span");
      const isDefinitive = diag.diagnosisType === "DEFINITIVO";
      typeBadge.className = isDefinitive
        ? "badge pc-diagnosis-badge-definitive"
        : "badge pc-diagnosis-badge-presumptive";
      typeBadge.textContent = diag.diagnosisType;
      badgesWrap.append(typeBadge);

      if (diag.code) {
        const codeBadge = document.createElement("span");
        codeBadge.className = "badge pc-diagnosis-code-badge pc-data-mono";
        codeBadge.textContent = diag.code;
        badgesWrap.append(codeBadge);
      }

      topRow.append(badgesWrap);

      if (isEditable) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline-secondary pc-diagnosis-edit-btn";
        editBtn.textContent = "Editar";
        editBtn.dataset.action = "edit-diagnosis";
        editBtn.dataset.diagnosisId = diag.id;
        editBtn.addEventListener("click", () => handleOpenEditDiagnosis(diag, editBtn));
        topRow.append(editBtn);
      }

      item.append(topRow);

      const descP = document.createElement("p");
      descP.className = "pc-diagnosis-item-desc";
      descP.textContent = diag.description;
      item.append(descP);

      const notesText = (diag.notes || "").trim();
      if (notesText) {
        if (notesText.length > 75) {
          const details = document.createElement("details");
          details.className = "pc-diagnosis-notes-details";
          const summary = document.createElement("summary");
          summary.className = "pc-diagnosis-notes-summary";
          summary.textContent = "Ver observaciones";
          const notesP = document.createElement("p");
          notesP.className = "pc-diagnosis-item-notes mb-0 mt-1";
          notesP.textContent = notesText;
          details.append(summary, notesP);
          item.append(details);
        } else {
          const notesP = document.createElement("p");
          notesP.className = "pc-diagnosis-item-notes mb-0";
          notesP.textContent = notesText;
          item.append(notesP);
        }
      }

      elements.diagnosesList.append(item);
    }
  }

  function getCurrentDiagnosisDraft() {
    return {
      diagnosisType: (elements.diagnosisTypeSelect?.value || "PRESUNTIVO").trim(),
      code: (elements.diagnosisCodeInput?.value || "").trim(),
      description: (elements.diagnosisDescriptionInput?.value || "").trim(),
      notes: (elements.diagnosisNotesInput?.value || "").trim()
    };
  }

  function hasDiagnosisDraftChanges() {
    if (isSavingDiagnosis) return true;
    const current = getCurrentDiagnosisDraft();
    const baseline = diagnosisInitialDraft || {
      diagnosisType: "PRESUNTIVO",
      code: "",
      description: "",
      notes: ""
    };
    return (
      current.diagnosisType !== baseline.diagnosisType ||
      current.code !== baseline.code ||
      current.description !== baseline.description ||
      current.notes !== baseline.notes
    );
  }

  function syncModalPatientContext(contextEl) {
    if (!contextEl) return;
    const patientName = (currentConsultation?.patientName || "").trim();
    const submeta = (elements.contextSubmeta && !elements.contextSubmeta.hidden)
      ? elements.contextSubmeta.textContent.trim()
      : "";
    const branchName = (currentConsultation?.branchName || "").trim();
    const nameEl = contextEl.querySelector("#diagnosis-context-patient-name, #prescription-context-patient-name");
    if (nameEl) {
      const avatarEl = contextEl.querySelector("#diagnosis-context-avatar, #prescription-context-avatar");
      const metaItemEl = contextEl.querySelector("#diagnosis-context-meta-item, #prescription-context-meta-item");
      const metaTextEl = contextEl.querySelector("#diagnosis-context-meta-text, #prescription-context-meta-text");
      const branchItemEl = contextEl.querySelector("#diagnosis-context-branch-item, #prescription-context-branch-item");
      const branchTextEl = contextEl.querySelector("#diagnosis-context-branch-text, #prescription-context-branch-text");
      nameEl.textContent = patientName || "Paciente";
      if (avatarEl) {
        avatarEl.textContent = (patientName || "PA").slice(0, 2).toUpperCase();
      }
      if (metaItemEl && metaTextEl) {
        metaTextEl.textContent = submeta;
        metaItemEl.hidden = !submeta;
      }
      if (branchItemEl && branchTextEl) {
        branchTextEl.textContent = branchName;
        branchItemEl.hidden = !branchName;
      }
      contextEl.hidden = !patientName && !submeta && !branchName;
      return;
    }
    const parts = [];
    if (patientName) parts.push(`Paciente: ${patientName}`);
    if (submeta) parts.push(submeta);
    if (branchName) parts.push(branchName);
    contextEl.textContent = parts.join(" · ");
    contextEl.hidden = parts.length === 0;
  }

  function openDiagnosisDialogModal() {
    if (elements.diagnosisDiscardConfirm) {
      elements.diagnosisDiscardConfirm.hidden = true;
    }
    syncModalPatientContext(elements.diagnosisDialogPatientContext);
    if (elements.diagnosisForm) {
      elements.diagnosisForm.hidden = false;
    }
    if (typeof elements.diagnosisDialog?.showModal === "function" && !elements.diagnosisDialog.open) {
      try {
        elements.diagnosisDialog.showModal();
      } catch (_) {
        // Fallback para entornos DOM sin implementación nativa de showModal
      }
    }
    updateFinalizeButtonState();
    elements.diagnosisDescriptionInput?.focus({ preventScroll: true });
  }

  function showDiagnosisDiscardConfirm() {
    if (!elements.diagnosisDiscardConfirm) return;
    elements.diagnosisDiscardConfirm.hidden = false;
    elements.diagnosisDiscardStayButton?.focus({ preventScroll: true });
  }

  function hideDiagnosisDiscardConfirm() {
    if (!elements.diagnosisDiscardConfirm) return;
    elements.diagnosisDiscardConfirm.hidden = true;
    elements.diagnosisDescriptionInput?.focus({ preventScroll: true });
  }

  function handleDiagnosisDialogCancel(event) {
    event.preventDefault();
    if (isSavingDiagnosis) return;
    if (hasDiagnosisDraftChanges()) {
      showDiagnosisDiscardConfirm();
      return;
    }
    handleCloseDiagnosisForm();
  }

  function handleRequestCloseDiagnosisDialog() {
    if (isSavingDiagnosis) return;
    if (hasDiagnosisDraftChanges()) {
      showDiagnosisDiscardConfirm();
      return;
    }
    handleCloseDiagnosisForm();
  }

  function handleOpenAddDiagnosis() {
    if (isReadOnly || !canUpdate || currentConsultation?.status !== "BORRADOR") return;
    resetDiagnosisAlerts();
    clearDiagnosisValidationErrors();
    editingDiagnosisId = null;
    lastDiagnosisTriggerElement = elements.diagnosisAddButton || document.activeElement || null;
    if (elements.diagnosisFormTitle) elements.diagnosisFormTitle.textContent = "Nuevo diagnóstico";
    if (elements.diagnosisIdInput) elements.diagnosisIdInput.value = "";
    if (elements.diagnosisTypeSelect) elements.diagnosisTypeSelect.value = "PRESUNTIVO";
    if (elements.diagnosisCodeInput) elements.diagnosisCodeInput.value = "";
    if (elements.diagnosisDescriptionInput) elements.diagnosisDescriptionInput.value = "";
    if (elements.diagnosisDescriptionCounter) elements.diagnosisDescriptionCounter.textContent = "0 / 300";
    if (elements.diagnosisNotesInput) elements.diagnosisNotesInput.value = "";
    diagnosisInitialDraft = {
      diagnosisType: "PRESUNTIVO",
      code: "",
      description: "",
      notes: ""
    };
    openDiagnosisDialogModal();
  }

  function handleOpenEditDiagnosis(diag, triggerElement = null) {
    if (isReadOnly || !canUpdate || currentConsultation?.status !== "BORRADOR") return;
    resetDiagnosisAlerts();
    clearDiagnosisValidationErrors();
    editingDiagnosisId = diag.id;
    lastDiagnosisTriggerElement = triggerElement || document.activeElement || elements.diagnosisAddButton || null;
    const initialType = diag.diagnosisType || "PRESUNTIVO";
    const initialCode = diag.code || "";
    const initialDesc = diag.description || "";
    const initialNotes = diag.notes || "";
    if (elements.diagnosisFormTitle) elements.diagnosisFormTitle.textContent = "Editar diagnóstico";
    if (elements.diagnosisIdInput) elements.diagnosisIdInput.value = diag.id;
    if (elements.diagnosisTypeSelect) elements.diagnosisTypeSelect.value = initialType;
    if (elements.diagnosisCodeInput) elements.diagnosisCodeInput.value = initialCode;
    if (elements.diagnosisDescriptionInput) {
      elements.diagnosisDescriptionInput.value = initialDesc;
      if (elements.diagnosisDescriptionCounter) {
        elements.diagnosisDescriptionCounter.textContent = `${initialDesc.length} / 300`;
      }
    }
    if (elements.diagnosisNotesInput) elements.diagnosisNotesInput.value = initialNotes;
    diagnosisInitialDraft = {
      diagnosisType: initialType.trim(),
      code: initialCode.trim(),
      description: initialDesc.trim(),
      notes: initialNotes.trim()
    };
    openDiagnosisDialogModal();
  }

  function handleCloseDiagnosisForm() {
    const wasOpen = Boolean(elements.diagnosisDialog?.open || (elements.diagnosisForm && !elements.diagnosisForm.hidden));
    const restoreTarget = lastDiagnosisTriggerElement;
    resetDiagnosisForm();
    resetDiagnosisAlerts();
    if (!wasOpen) return;
    if (restoreTarget && restoreTarget.isConnected && !restoreTarget.hidden && typeof restoreTarget.focus === "function") {
      restoreTarget.focus({ preventScroll: true });
    } else if (elements.diagnosisAddButton && !elements.diagnosisAddButton.hidden) {
      elements.diagnosisAddButton.focus({ preventScroll: true });
    }
  }

  function resetDiagnosisForm() {
    editingDiagnosisId = null;
    diagnosisInitialDraft = null;
    lastDiagnosisTriggerElement = null;
    if (elements.diagnosisDiscardConfirm) {
      elements.diagnosisDiscardConfirm.hidden = true;
    }
    if (elements.diagnosisIdInput) elements.diagnosisIdInput.value = "";
    if (elements.diagnosisTypeSelect) elements.diagnosisTypeSelect.value = "PRESUNTIVO";
    if (elements.diagnosisCodeInput) elements.diagnosisCodeInput.value = "";
    if (elements.diagnosisDescriptionInput) elements.diagnosisDescriptionInput.value = "";
    if (elements.diagnosisDescriptionCounter) elements.diagnosisDescriptionCounter.textContent = "0 / 300";
    if (elements.diagnosisNotesInput) elements.diagnosisNotesInput.value = "";
    if (elements.diagnosisForm) elements.diagnosisForm.hidden = true;
    if (typeof elements.diagnosisDialog?.close === "function" && elements.diagnosisDialog.open) {
      try {
        elements.diagnosisDialog.close();
      } catch (_) {
        // Ignorar si el modal ya estaba cerrado
      }
    }
    clearDiagnosisValidationErrors();
    updateFinalizeButtonState();
  }

  function updateDiagnosisDescriptionCounter() {
    const len = elements.diagnosisDescriptionInput?.value.length ?? 0;
    if (elements.diagnosisDescriptionCounter) {
      elements.diagnosisDescriptionCounter.textContent = `${len} / 300`;
      elements.diagnosisDescriptionCounter.classList.toggle("is-near-limit", len >= 260 && len < 300);
      elements.diagnosisDescriptionCounter.classList.toggle("is-at-limit", len >= 300);
    }
  }

  async function handleDiagnosisSubmit(event) {
    event.preventDefault();
    if (isReadOnly || !currentConsultationId || !currentConsultation || isSavingDiagnosis) return;
    if (!canUpdate || currentConsultation.status !== "BORRADOR") return;

    resetDiagnosisAlerts();
    clearDiagnosisValidationErrors();

    const descVal = elements.diagnosisDescriptionInput?.value.trim() ?? "";
    const typeVal = elements.diagnosisTypeSelect?.value.trim() ?? "";
    const codeVal = elements.diagnosisCodeInput?.value.trim() ?? "";
    const notesVal = elements.diagnosisNotesInput?.value.trim() ?? "";

    if (!descVal) {
      elements.diagnosisDescriptionInput?.setAttribute("aria-invalid", "true");
      showDiagnosisValidation("La descripción del diagnóstico es obligatoria.");
      elements.diagnosisDescriptionInput?.focus({ preventScroll: true });
      return;
    }
    if (descVal.length > 300) {
      elements.diagnosisDescriptionInput?.setAttribute("aria-invalid", "true");
      showDiagnosisValidation("La descripción no debe exceder los 300 caracteres.");
      elements.diagnosisDescriptionInput?.focus({ preventScroll: true });
      return;
    }
    if (!typeVal || (typeVal !== "PRESUNTIVO" && typeVal !== "DEFINITIVO")) {
      elements.diagnosisTypeSelect?.setAttribute("aria-invalid", "true");
      showDiagnosisValidation("El tipo de diagnóstico debe ser PRESUNTIVO o DEFINITIVO.");
      elements.diagnosisTypeSelect?.focus({ preventScroll: true });
      return;
    }
    if (codeVal.length > 50) {
      elements.diagnosisCodeInput?.setAttribute("aria-invalid", "true");
      showDiagnosisValidation("El código no debe exceder los 50 caracteres.");
      elements.diagnosisCodeInput?.focus({ preventScroll: true });
      return;
    }
    if (notesVal.length > 2000) {
      elements.diagnosisNotesInput?.setAttribute("aria-invalid", "true");
      showDiagnosisValidation("Las notas no deben exceder los 2000 caracteres.");
      elements.diagnosisNotesInput?.focus({ preventScroll: true });
      return;
    }

    const payload = {
      description: descVal,
      diagnosisType: typeVal,
      code: codeVal || null,
      notes: notesVal || null
    };

    const submissionRequestId = activeRequestId;
    const targetConsultationId = currentConsultationId;
    const targetDiagnosisId = editingDiagnosisId;
    setSavingDiagnosisState(true);

    try {
      if (targetDiagnosisId) {
        await client.requestJson(
          `/api/v1/consultations/${encodeURIComponent(targetConsultationId)}/diagnoses/${encodeURIComponent(targetDiagnosisId)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          }
        );
      } else {
        await client.requestJson(
          `/api/v1/consultations/${encodeURIComponent(targetConsultationId)}/diagnoses`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          }
        );
      }

      if (submissionRequestId !== activeRequestId || targetConsultationId !== currentConsultationId) {
        return;
      }

      resetDiagnosisForm();
      showDiagnosisNotice(targetDiagnosisId ? "Diagnóstico actualizado correctamente en borrador." : "Diagnóstico registrado correctamente en borrador.");
      await loadDiagnoses(targetConsultationId, submissionRequestId);
      elements.diagnosisNotice?.focus({ preventScroll: true });
    } catch (error) {
      if (submissionRequestId !== activeRequestId || targetConsultationId !== currentConsultationId) {
        return;
      }

      const message = (error instanceof ApiRequestError && error.message)
        ? error.message
        : "No fue posible guardar el diagnóstico.";
      const correlationSuffix = (error instanceof ApiRequestError && error.correlationId)
        ? ` (ID de correlación: ${error.correlationId})`
        : "";

      if (error instanceof ApiRequestError && error.status === 409) {
        if (currentConsultation) {
          currentConsultation.status = "CONFLICTO";
        }
        setFormEditable(false);
        showDiagnosisError(message, correlationSuffix);
        elements.diagnosisError?.focus({ preventScroll: true });
        return;
      }

      showDiagnosisError(message, correlationSuffix);
      elements.diagnosisError?.focus({ preventScroll: true });
    } finally {
      if (submissionRequestId === activeRequestId && targetConsultationId === currentConsultationId) {
        setSavingDiagnosisState(false);
      }
    }
  }

  function setSavingDiagnosisState(saving) {
    isSavingDiagnosis = saving;
    if (elements.diagnosisSaveButton) elements.diagnosisSaveButton.disabled = saving;
    if (elements.diagnosisSaveSpinner) elements.diagnosisSaveSpinner.hidden = !saving;
    if (elements.diagnosisCancelButton) elements.diagnosisCancelButton.disabled = saving;
    if (elements.diagnosisDialogCloseButton) elements.diagnosisDialogCloseButton.disabled = saving;
    if (elements.diagnosisDiscardConfirmButton) elements.diagnosisDiscardConfirmButton.disabled = saving;
    if (elements.diagnosisSaveLabel) {
      elements.diagnosisSaveLabel.textContent = saving ? "Guardando..." : "Guardar diagnóstico";
    }
    updateFinalizeButtonState();
  }

  function resetDiagnosisAlerts() {
    if (elements.diagnosisNotice) elements.diagnosisNotice.hidden = true;
    if (elements.diagnosisError) elements.diagnosisError.hidden = true;
    if (elements.diagnosisValidation) elements.diagnosisValidation.hidden = true;
    if (elements.diagnosesLoadError) elements.diagnosesLoadError.hidden = true;
  }

  function clearDiagnosisValidationErrors() {
    elements.diagnosisDescriptionInput?.removeAttribute("aria-invalid");
    elements.diagnosisTypeSelect?.removeAttribute("aria-invalid");
    elements.diagnosisCodeInput?.removeAttribute("aria-invalid");
    elements.diagnosisNotesInput?.removeAttribute("aria-invalid");
  }

  function showDiagnosisNotice(message) {
    if (elements.diagnosisNotice) {
      elements.diagnosisNotice.hidden = true;
      elements.diagnosisNotice.textContent = "";
    }
    showToast({ variant: "success", message, document });
  }

  function showDiagnosisError(message, correlation) {
    if (elements.diagnosisErrorMessage) elements.diagnosisErrorMessage.textContent = message;
    if (elements.diagnosisErrorCorrelation) {
      elements.diagnosisErrorCorrelation.textContent = correlation;
      elements.diagnosisErrorCorrelation.hidden = !correlation;
    }
    if (elements.diagnosisError) elements.diagnosisError.hidden = false;
  }

  function showDiagnosisValidation(message) {
    if (elements.diagnosisValidationMessage) elements.diagnosisValidationMessage.textContent = message;
    if (elements.diagnosisValidation) elements.diagnosisValidation.hidden = false;
  }

  // ==========================================
  // HU-023: PRESCRIPCIONES MÉDICAS EXTERNAS
  // ==========================================

  async function loadPrescriptions(consultationId, requestId) {
    if (!elements.prescriptionsSection) return;
    if (elements.prescriptionsLoading) elements.prescriptionsLoading.hidden = false;
    if (elements.prescriptionsList) elements.prescriptionsList.hidden = true;
    if (elements.prescriptionsEmpty) elements.prescriptionsEmpty.hidden = true;
    if (elements.prescriptionsLoadError) elements.prescriptionsLoadError.hidden = true;

    try {
      const list = await client.requestJson(`/api/v1/consultations/${encodeURIComponent(consultationId)}/prescriptions`);
      if (requestId !== activeRequestId || consultationId !== currentConsultationId) return;

      if (!Array.isArray(list)) {
        throw new ApiRequestError({
          kind: "INVALID_RESPONSE",
          code: "INVALID_RESPONSE",
          message: "La respuesta de prescripciones no tiene un formato de lista válido."
        });
      }

      currentPrescriptions = list;
      renderPrescriptions(currentPrescriptions);
      const isEditable = !isReadOnly && canUpdate && currentConsultation?.status === "BORRADOR";
      const isVetAssigned = !currentConsultation?.veterinarianId || !currentUserId || currentConsultation.veterinarianId === currentUserId;
      if (elements.prescriptionAddButton) {
        elements.prescriptionAddButton.hidden = !(isEditable && isVetAssigned);
      }
    } catch (err) {
      if (requestId !== activeRequestId || consultationId !== currentConsultationId) return;
      currentPrescriptions = [];
      if (elements.prescriptionsList) {
        elements.prescriptionsList.replaceChildren();
        elements.prescriptionsList.hidden = true;
      }
      if (elements.prescriptionsEmpty) elements.prescriptionsEmpty.hidden = true;
      if (elements.prescriptionsCounter) elements.prescriptionsCounter.textContent = "0";

      if (elements.prescriptionsLoadError) {
        elements.prescriptionsLoadError.hidden = false;
        if (elements.prescriptionsLoadErrorMessage) {
          elements.prescriptionsLoadErrorMessage.textContent =
            err instanceof ApiRequestError
              ? err.message
              : (err?.message || "No fue posible consultar las prescripciones de la consulta.");
        }
        if (elements.prescriptionsLoadErrorCorrelation) {
          const correlationId = err instanceof ApiRequestError ? err.correlationId : err?.correlationId;
          elements.prescriptionsLoadErrorCorrelation.textContent = correlationId
            ? `Código de seguimiento: ${correlationId}`
            : "";
          elements.prescriptionsLoadErrorCorrelation.hidden = !correlationId;
        }
        elements.prescriptionsLoadError.focus?.({ preventScroll: true });
      }
    } finally {
      if (requestId === activeRequestId && consultationId === currentConsultationId) {
        if (elements.prescriptionsLoading) elements.prescriptionsLoading.hidden = true;
      }
    }
  }

  function renderPrescriptions(list) {
    if (!elements.prescriptionsList) return;
    if (elements.prescriptionsLoadError) elements.prescriptionsLoadError.hidden = true;
    elements.prescriptionsList.replaceChildren();
    if (elements.prescriptionsCounter) {
      elements.prescriptionsCounter.textContent = String(list.length);
    }
    if (list.length === 0) {
      if (elements.prescriptionsEmpty) elements.prescriptionsEmpty.hidden = false;
      elements.prescriptionsList.hidden = true;
      return;
    }
    if (elements.prescriptionsEmpty) elements.prescriptionsEmpty.hidden = true;
    elements.prescriptionsList.hidden = false;

    for (const presc of list) {
      const card = document.createElement("div");
      card.className = "card border rounded p-2.5 bg-white pc-prescription-card";
      card.dataset.prescriptionId = presc.id;

      const items = Array.isArray(presc.items) ? presc.items : [];
      const itemCount = items.length;
      const rawStatus = (presc.status || "EMITIDA").toUpperCase();
      const statusLabel = rawStatus === "EMITIDA" ? "Emitida" : (presc.status || "Emitida");

      // 1. Fila superior compacta: estado textual, cantidad de medicamentos y botón "Ver detalle"
      const summaryTop = document.createElement("div");
      summaryTop.className = "pc-prescription-summary-top";

      const badgesGroup = document.createElement("div");
      badgesGroup.className = "pc-prescription-summary-badges";

      const statusBadge = document.createElement("span");
      statusBadge.className = rawStatus === "EMITIDA"
        ? "badge pc-prescription-badge-issued"
        : "badge pc-prescription-badge-neutral";
      statusBadge.textContent = statusLabel;
      badgesGroup.append(statusBadge);

      const countBadge = document.createElement("span");
      countBadge.className = "badge pc-prescription-count-pill";
      countBadge.textContent = `${itemCount} ${itemCount === 1 ? "medicamento" : "medicamentos"}`;
      badgesGroup.append(countBadge);

      summaryTop.append(badgesGroup);

      const detailId = `prescription-detail-${presc.id || Math.random().toString(36).slice(2, 8)}`;
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn btn-sm btn-outline-primary pc-prescription-toggle-btn";
      toggleBtn.textContent = "Ver detalle";
      toggleBtn.setAttribute("aria-expanded", "false");
      toggleBtn.setAttribute("aria-controls", detailId);
      summaryTop.append(toggleBtn);

      card.append(summaryTop);

      // 2. Metadatos legibles: fecha/hora en español y folio/profesional secundarios (solo si existen)
      const metaRow = document.createElement("div");
      metaRow.className = "pc-prescription-summary-meta";

      if (presc.issuedAt) {
        const dateSpan = document.createElement("span");
        dateSpan.className = "pc-prescription-date";
        try {
          const date = new Date(presc.issuedAt);
          dateSpan.textContent = isNaN(date.getTime())
            ? presc.issuedAt
            : date.toLocaleString(getLocale(), {
              year: "numeric",
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit"
            });
        } catch {
          dateSpan.textContent = presc.issuedAt;
        }
        metaRow.append(dateSpan);
      }

      if (presc.id) {
        const folioSpan = document.createElement("span");
        folioSpan.className = "pc-prescription-secondary-meta pc-data-mono";
        folioSpan.textContent = `Folio #${String(presc.id).substring(0, 8)}`;
        folioSpan.title = `Folio completo: ${presc.id}`;
        metaRow.append(folioSpan);
      }

      const vetName = (presc.veterinarianFullName || presc.issuedByName || presc.prescriberName || "").trim();
      if (vetName) {
        const vetSpan = document.createElement("span");
        vetSpan.className = "pc-prescription-secondary-meta";
        vetSpan.textContent = vetName;
        metaRow.append(vetSpan);
      }

      if (metaRow.childElementCount > 0) {
        card.append(metaRow);
      }

      // 3. Vista previa breve de nombres de medicamentos
      if (itemCount > 0) {
        const MAX_MED_PREVIEW = 3;
        const previewNames = items
          .slice(0, MAX_MED_PREVIEW)
          .map(it => it.medicationName || "Medicamento");
        const previewDiv = document.createElement("div");
        previewDiv.className = "pc-prescription-preview";
        const previewText = previewNames.join(" · ");
        previewDiv.textContent = itemCount > MAX_MED_PREVIEW
          ? `${previewText} · y ${itemCount - MAX_MED_PREVIEW} más`
          : previewText;
        card.append(previewDiv);
      }

      // 4. Panel de detalle completo (oculto inicialmente, desplegable con "Ver detalle")
      const detailPanel = document.createElement("div");
      detailPanel.id = detailId;
      detailPanel.className = "pc-prescription-detail-panel";
      detailPanel.hidden = true;

      if (itemCount > 0) {
        const itemsList = document.createElement("div");
        itemsList.className = "pc-prescription-detail-items";

        for (const item of items) {
          const itemBox = document.createElement("div");
          itemBox.className = "pc-prescription-detail-item";

          const itemHead = document.createElement("div");
          itemHead.className = "pc-prescription-detail-item-head";

          const medName = document.createElement("span");
          medName.className = "pc-prescription-detail-med-name";
          medName.textContent = item.medicationName || "Medicamento";
          itemHead.append(medName);

          const dispBadge = document.createElement("span");
          if (item.dispensed) {
            dispBadge.className = "badge pc-prescription-dispensed-badge";
            dispBadge.textContent = `Dispensado (${item.dispenseQuantity != null ? item.dispenseQuantity : "OK"})`;
          } else if (item.productId) {
            dispBadge.className = "badge pc-prescription-pending-badge";
            dispBadge.textContent = `Pendiente dispensación (${item.dispenseQuantity != null ? item.dispenseQuantity : "—"})`;
          } else {
            dispBadge.className = "badge pc-prescription-external-badge";
            dispBadge.textContent = "Externo";
          }
          itemHead.append(dispBadge);
          itemBox.append(itemHead);

          const dl = document.createElement("dl");
          dl.className = "pc-prescription-detail-grid";
          const fields = [
            ["Dosis", item.dosage || "—"],
            ["Frecuencia", item.frequency || "—"],
            ["Duración", item.duration || "—"],
            ["Vía", item.route || "—"]
          ];
          for (const [label, val] of fields) {
            const group = document.createElement("div");
            group.className = "pc-prescription-detail-field";
            const dt = document.createElement("dt");
            dt.textContent = label;
            const dd = document.createElement("dd");
            dd.textContent = val;
            group.append(dt, dd);
            dl.append(group);
          }
          itemBox.append(dl);

          const specInst = (item.instructions || item.specificInstructions || "").trim();
          const instRow = document.createElement("div");
          instRow.className = "pc-prescription-detail-inst";
          const instLabel = document.createElement("span");
          instLabel.className = "pc-prescription-detail-inst-label";
          instLabel.textContent = "Indicaciones: ";
          const instText = document.createElement("span");
          instText.className = specInst ? "pc-prescription-detail-inst-text" : "pc-prescription-detail-inst-empty";
          instText.textContent = specInst || "Sin indicaciones específicas";
          instRow.append(instLabel, instText);
          itemBox.append(instRow);

          itemsList.append(itemBox);
        }
        detailPanel.append(itemsList);
      }

      // Indicaciones generales (con estado vacío discreto cuando no existen)
      const genText = (presc.generalInstructions || "").trim();
      const genInstDiv = document.createElement("div");
      genInstDiv.className = genText ? "pc-prescription-general-box" : "pc-prescription-general-empty";
      if (genText) {
        const genInstTitle = document.createElement("div");
        genInstTitle.className = "pc-prescription-general-title";
        genInstTitle.textContent = "Indicaciones generales";
        const genInstBody = document.createElement("p");
        genInstBody.className = "pc-prescription-general-text mb-0";
        genInstBody.textContent = genText;
        genInstDiv.append(genInstTitle, genInstBody);
      } else {
        genInstDiv.textContent = "Sin indicaciones generales registradas.";
      }
      detailPanel.append(genInstDiv);

      // Footer de origen/dispensación
      const footer = document.createElement("div");
      footer.className = "pc-prescription-detail-footer";
      const footerDisclaimer = document.createElement("span");
      const footerBadge = document.createElement("span");

      const hasCatalogItems = items.some(it => it.productId);
      const allDispensed = hasCatalogItems && items.filter(it => it.productId).every(it => it.dispensed);

      if (hasCatalogItems) {
        footerDisclaimer.textContent = allDispensed
          ? "Medicamentos dispensados de farmacia / almacén"
          : "Medicamentos vinculados a catálogo con consumo al finalizar";
        footerBadge.className = allDispensed ? "badge pc-prescription-dispensed-badge" : "badge pc-prescription-pending-badge";
        footerBadge.textContent = allDispensed ? "Dispensación completada" : "Consumo pendiente de finalización";
      } else {
        footerDisclaimer.textContent = "Medicamentos externos al catálogo";
        footerBadge.className = "badge pc-prescription-external-badge";
        footerBadge.textContent = "Sin dispensación de almacén";
      }
      footer.append(footerDisclaimer, footerBadge);
      detailPanel.append(footer);

      toggleBtn.addEventListener("click", () => {
        const willOpen = detailPanel.hidden;
        detailPanel.hidden = !willOpen;
        toggleBtn.setAttribute("aria-expanded", String(willOpen));
        toggleBtn.textContent = willOpen ? "Ocultar detalle" : "Ver detalle";
      });

      card.append(detailPanel);
      elements.prescriptionsList.append(card);
    }
  }

  function handleOpenPrescriptionForm() {
    if (isReadOnly || !canUpdate || currentConsultation?.status !== "BORRADOR") return;
    if (!catalogProductsLoaded && !isLoadingProducts) {
      loadCatalogProducts(activeRequestId, currentConsultationId, sessionEpoch);
    }
    resetPrescriptionAlerts();
    clearPrescriptionValidationErrors();
    currentPrescriptionIdempotencyKey = (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
      ? crypto.randomUUID()
      : `presc-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

    if (elements.prescriptionGeneralInstructions) {
      elements.prescriptionGeneralInstructions.value = "";
    }
    if (elements.prescriptionInstructionsCounter) {
      elements.prescriptionInstructionsCounter.textContent = "0 / 2000";
    }
    if (elements.prescriptionItemsContainer) {
      elements.prescriptionItemsContainer.replaceChildren();
      addPrescriptionItemRow();
    }
    if (elements.prescriptionForm) {
      elements.prescriptionForm.hidden = false;
    }
    if (elements.prescriptionDiscardConfirm) {
      elements.prescriptionDiscardConfirm.hidden = true;
    }
    updatePrescriptionDialogPatientContext();
    if (typeof elements.prescriptionDialog?.showModal === "function" && !elements.prescriptionDialog.open) {
      try {
        elements.prescriptionDialog.showModal();
      } catch (_) {
        // Fallback para entornos DOM sin implementación nativa de showModal
      }
    }
    updateFinalizeButtonState();
    const firstInput = elements.prescriptionItemsContainer?.querySelector(".pc-prescription-item-name");
    firstInput?.focus({ preventScroll: true });
  }

  function updatePrescriptionDialogPatientContext() {
    syncModalPatientContext(elements.prescriptionDialogPatientContext);
  }

  function hasPrescriptionDraftChanges() {
    if (isSavingPrescription) return true;
    if ((elements.prescriptionGeneralInstructions?.value || "").trim().length > 0) {
      return true;
    }
    const rows = elements.prescriptionItemsContainer?.querySelectorAll(".pc-prescription-item-row") || [];
    if (rows.length > 1) return true;
    for (const row of rows) {
      const selectors = [
        ".pc-prescription-item-search",
        ".pc-prescription-item-product",
        ".pc-prescription-item-name",
        ".pc-prescription-item-quantity",
        ".pc-prescription-item-batch",
        ".pc-prescription-item-dosage",
        ".pc-prescription-item-frequency",
        ".pc-prescription-item-duration",
        ".pc-prescription-item-route",
        ".pc-prescription-item-instructions"
      ];
      for (const sel of selectors) {
        const ctrl = row.querySelector(sel);
        if (ctrl && String(ctrl.value || "").trim().length > 0) {
          return true;
        }
      }
    }
    return false;
  }

  function showPrescriptionDiscardConfirm() {
    if (!elements.prescriptionDiscardConfirm) return;
    elements.prescriptionDiscardConfirm.hidden = false;
    elements.prescriptionDiscardStayButton?.focus({ preventScroll: true });
  }

  function hidePrescriptionDiscardConfirm() {
    if (!elements.prescriptionDiscardConfirm) return;
    elements.prescriptionDiscardConfirm.hidden = true;
    const firstInput = elements.prescriptionItemsContainer?.querySelector(".pc-prescription-item-name");
    firstInput?.focus({ preventScroll: true });
  }

  function handlePrescriptionDialogCancel(event) {
    event.preventDefault();
    if (isSavingPrescription) return;
    if (hasPrescriptionDraftChanges()) {
      showPrescriptionDiscardConfirm();
      return;
    }
    handleClosePrescriptionForm();
  }

  function handleRequestClosePrescriptionDialog() {
    if (isSavingPrescription) return;
    if (hasPrescriptionDraftChanges()) {
      showPrescriptionDiscardConfirm();
      return;
    }
    handleClosePrescriptionForm();
  }

  function handleClosePrescriptionForm() {
    const wasOpen = Boolean(elements.prescriptionDialog?.open || (elements.prescriptionForm && !elements.prescriptionForm.hidden));
    resetPrescriptionForm();
    resetPrescriptionAlerts();
    if (wasOpen && elements.prescriptionAddButton && !elements.prescriptionAddButton.hidden) {
      elements.prescriptionAddButton.focus({ preventScroll: true });
    }
  }

  function resetPrescriptionForm() {
    currentPrescriptionIdempotencyKey = null;
    if (elements.prescriptionDiscardConfirm) {
      elements.prescriptionDiscardConfirm.hidden = true;
    }
    if (elements.prescriptionGeneralInstructions) {
      elements.prescriptionGeneralInstructions.value = "";
    }
    if (elements.prescriptionInstructionsCounter) {
      elements.prescriptionInstructionsCounter.textContent = "0 / 2000";
    }
    if (elements.prescriptionItemsContainer) {
      elements.prescriptionItemsContainer.replaceChildren();
    }
    if (elements.prescriptionForm) {
      elements.prescriptionForm.hidden = true;
    }
    if (typeof elements.prescriptionDialog?.close === "function" && elements.prescriptionDialog.open) {
      try {
        elements.prescriptionDialog.close();
      } catch (_) {
        // Ignore if already closed
      }
    }
    clearPrescriptionValidationErrors();
    updateFinalizeButtonState();
  }

  function setControlError(control, errorId, message) {
    if (!control) return;
    control.setAttribute("aria-invalid", "true");
    control.classList.add("is-invalid");

    let errorEl = document.getElementById(errorId);
    if (!errorEl) {
      errorEl = document.createElement("div");
      errorEl.id = errorId;
      errorEl.className = "invalid-feedback d-block pc-prescription-item-error";
      control.insertAdjacentElement("afterend", errorEl);
    }
    errorEl.textContent = message;
    errorEl.hidden = false;

    const describedBy = (control.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    if (!describedBy.includes(errorId)) {
      describedBy.push(errorId);
      control.setAttribute("aria-describedby", describedBy.join(" "));
    }
  }

  function clearControlError(control, errorId) {
    if (!control) return;
    control.removeAttribute("aria-invalid");
    control.classList.remove("is-invalid");

    const errorEl = document.getElementById(errorId);
    if (errorEl) {
      errorEl.remove();
    }

    const describedBy = (control.getAttribute("aria-describedby") || "")
      .split(/\s+/)
      .filter(Boolean)
      .filter(id => id !== errorId);
    if (describedBy.length > 0) {
      control.setAttribute("aria-describedby", describedBy.join(" "));
    } else {
      control.removeAttribute("aria-describedby");
    }
  }

  function addPrescriptionItemRow(initialData = {}) {
    if (!elements.prescriptionItemsContainer) return null;

    const itemId = ++prescriptionItemSequence;
    const row = document.createElement("div");
    row.id = `prescription-item-row-${itemId}`;
    row.className = "card border p-3 bg-white pc-prescription-item-row";
    row.setAttribute("role", "group");

    // Top bar: badge & remove button
    const topBar = document.createElement("div");
    topBar.className = "pc-prescription-item-top";

    const badge = document.createElement("span");
    badge.id = `prescription-item-${itemId}-badge`;
    badge.className = "pc-prescription-item-badge";
    badge.textContent = "Medicamento";
    topBar.append(badge);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn pc-prescription-item-remove-btn";
    removeBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
    removeBtn.title = "Eliminar medicamento";
    removeBtn.setAttribute("aria-label", "Eliminar medicamento");
    removeBtn.addEventListener("click", () => {
      const container = elements.prescriptionItemsContainer;
      const allRows = container ? Array.from(container.querySelectorAll(".pc-prescription-item-row")) : [];
      const currentIndex = allRows.indexOf(row);

      row.remove();
      updatePrescriptionItemRowsState();

      const remainingRows = container ? Array.from(container.querySelectorAll(".pc-prescription-item-row")) : [];
      if (remainingRows.length > 0) {
        const targetRow = remainingRows[currentIndex] || remainingRows[currentIndex - 1] || remainingRows[0];
        const targetRemoveBtn = targetRow.querySelector(".pc-prescription-item-remove-btn");
        if (targetRemoveBtn && !targetRemoveBtn.disabled) {
          targetRemoveBtn.focus({ preventScroll: true });
        } else {
          const targetNameInput = targetRow.querySelector(".pc-prescription-item-name");
          if (targetNameInput) {
            targetNameInput.focus({ preventScroll: true });
          } else if (elements.prescriptionAddItemRowButton) {
            elements.prescriptionAddItemRowButton.focus({ preventScroll: true });
          }
        }
      } else if (elements.prescriptionAddItemRowButton) {
        elements.prescriptionAddItemRowButton.focus({ preventScroll: true });
      }
    });
    topBar.append(removeBtn);
    row.append(topBar);

    // Form fields grid
    const bodyWrap = document.createElement("div");
    bodyWrap.className = "pc-prescription-item-body";
    const grid = document.createElement("div");
    grid.className = "row g-2";
    bodyWrap.append(grid);

    // 0. Product selector (Catálogo vs Externo) with remote search & pagination (F03)
    const colProduct = document.createElement("div");
    colProduct.className = "col-12 pc-prescription-item-product-col";

    const labelProduct = document.createElement("label");
    labelProduct.className = "form-label small fw-semibold mb-0";
    labelProduct.textContent = "Origen del medicamento";
    labelProduct.id = `prescription-item-${itemId}-product-label`;

    const originToggle = document.createElement("div");
    originToggle.className = "pc-prescription-origin-toggle";
    originToggle.setAttribute("role", "group");
    originToggle.setAttribute("aria-label", "Seleccionar origen del medicamento");

    function createOriginOptionButton(labelText, descText, iconSvg, isSelected) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = isSelected ? "btn pc-origin-btn is-active" : "btn pc-origin-btn";
      btn.setAttribute("aria-pressed", String(isSelected));

      const lead = document.createElement("span");
      lead.className = "pc-origin-lead";

      const iconWrap = document.createElement("span");
      iconWrap.className = "pc-origin-icon";
      iconWrap.setAttribute("aria-hidden", "true");
      iconWrap.innerHTML = iconSvg;

      const textGroup = document.createElement("span");
      textGroup.className = "min-w-0";

      const textSpan = document.createElement("span");
      textSpan.className = "pc-origin-label";
      textSpan.textContent = labelText;

      const descSpan = document.createElement("span");
      descSpan.className = "pc-origin-desc";
      descSpan.textContent = descText;

      textGroup.append(textSpan, descSpan);
      lead.append(iconWrap, textGroup);

      const checkIcon = document.createElement("span");
      checkIcon.className = "pc-origin-check";
      checkIcon.setAttribute("aria-hidden", "true");
      checkIcon.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

      btn.append(lead, checkIcon);
      return btn;
    }

    const originCatalogBtn = createOriginOptionButton(
      "Producto del catálogo",
      "Vinculado al inventario",
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>',
      true
    );
    const originExternalBtn = createOriginOptionButton(
      "Medicamento externo",
      "Sin consumo de existencias",
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg>',
      false
    );

    originToggle.append(originCatalogBtn, originExternalBtn);

    const originHeader = document.createElement("div");
    originHeader.className = "pc-prescription-item-origin-header";
    originHeader.append(labelProduct, originToggle);

    const catalogPanel = document.createElement("div");
    catalogPanel.className = "pc-prescription-item-catalog-panel";

    const searchGroup = document.createElement("div");
    searchGroup.className = "input-group input-group-sm pc-prescription-item-search-group";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control form-control-sm pc-prescription-item-search";
    searchInput.id = `prescription-item-${itemId}-search`;
    searchInput.placeholder = "Buscar en catálogo por nombre o SKU…";
    searchInput.setAttribute("aria-label", "Buscar en catálogo");

    const searchBtn = document.createElement("button");
    searchBtn.type = "button";
    searchBtn.className = "btn btn-outline-secondary pc-prescription-item-search-btn";
    searchBtn.id = `prescription-item-${itemId}-search-btn`;
    searchBtn.textContent = "Buscar";
    searchBtn.setAttribute("aria-label", "Buscar productos en catálogo");

    searchGroup.append(searchInput, searchBtn);

    const selectProduct = document.createElement("select");
    selectProduct.className = "form-select pc-prescription-item-product";
    selectProduct.id = `prescription-item-${itemId}-product`;
    selectProduct.dataset.searchable = "true";
    selectProduct.dataset.searchPlaceholder = "Buscar en catálogo por nombre o SKU...";
    labelProduct.htmlFor = selectProduct.id;
    selectProduct.setAttribute("aria-describedby", `prescription-item-${itemId}-catalog-status`);

    searchGroup.hidden = true;
    const originControlsGrid = document.createElement("div");
    originControlsGrid.className = "pc-prescription-item-origin-controls";
    originControlsGrid.append(searchGroup, selectProduct);

    const paginationBar = document.createElement("div");
    paginationBar.className = "mt-1 pc-prescription-item-pagination";
    paginationBar.hidden = true;

    const navButtonGroup = document.createElement("div");
    navButtonGroup.className = "btn-group btn-group-sm";
    navButtonGroup.setAttribute("role", "group");
    navButtonGroup.setAttribute("aria-label", "Paginación de catálogo");

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "btn btn-outline-secondary pc-prescription-item-prev-btn";
    prevBtn.id = `prescription-item-${itemId}-prev-btn`;
    prevBtn.textContent = "◀";
    prevBtn.setAttribute("aria-label", "Página anterior de catálogo");
    prevBtn.disabled = true;

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "btn btn-outline-secondary pc-prescription-item-next-btn";
    nextBtn.id = `prescription-item-${itemId}-next-btn`;
    nextBtn.textContent = "▶";
    nextBtn.setAttribute("aria-label", "Página siguiente de catálogo");
    nextBtn.disabled = true;

    navButtonGroup.append(prevBtn, nextBtn);

    const pageInfo = document.createElement("span");
    pageInfo.className = "small text-secondary pc-prescription-item-page-info";
    pageInfo.id = `prescription-item-${itemId}-page-info`;
    pageInfo.setAttribute("aria-live", "polite");
    pageInfo.textContent = "Pág. 1/1";

    paginationBar.append(navButtonGroup, pageInfo);

    const statusDiv = document.createElement("div");
    statusDiv.className = "form-text small text-secondary pc-prescription-item-catalog-status";
    statusDiv.id = `prescription-item-${itemId}-catalog-status`;
    statusDiv.setAttribute("aria-live", "polite");
    statusDiv.hidden = true;

    const errorDiv = document.createElement("div");
    errorDiv.className = "alert alert-danger py-1 px-2 my-1 small pc-prescription-item-catalog-error";
    errorDiv.id = `prescription-item-${itemId}-catalog-error`;
    errorDiv.setAttribute("role", "alert");
    errorDiv.hidden = true;

    const errorSpan = document.createElement("span");
    errorSpan.className = "pc-prescription-item-catalog-error-text";
    errorSpan.textContent = "Error al cargar el catálogo de productos.";

    const errorActions = document.createElement("div");
    errorActions.className = "pc-prescription-item-catalog-error-actions";

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn btn-link btn-sm p-0 text-danger pc-prescription-item-catalog-retry-btn";
    retryBtn.textContent = "Reintentar";
    retryBtn.setAttribute("aria-label", "Reintentar carga de catálogo");

    const switchExternalBtn = document.createElement("button");
    switchExternalBtn.type = "button";
    switchExternalBtn.className = "btn btn-link btn-sm p-0 pc-prescription-item-use-external-btn";
    switchExternalBtn.textContent = "Usar externo";
    switchExternalBtn.setAttribute("aria-label", "Usar medicamento externo");

    errorActions.append(retryBtn, switchExternalBtn);
    errorDiv.append(errorSpan, errorActions);

    catalogPanel.append(originControlsGrid, paginationBar, statusDiv, errorDiv);
    colProduct.append(originHeader, catalogPanel);

    // Row-specific catalog state (F03)
    let rowQuery = "";
    let rowPage = 0;
    const rowPageSize = 20;
    let rowTotalPages = catalogTotalPages || 1;
    let rowTotalElements = catalogTotalElements || 0;
    let rowCatalogLoadId = 0;
    let rowCurrentProducts = catalogProducts.length > 0 ? [...catalogProducts] : [];
    let selectedProductData = null;

    function updatePaginationControls() {
      const hasMultiplePages = rowTotalPages > 1 && rowCurrentProducts.length > 0;
      prevBtn.disabled = rowPage <= 0;
      nextBtn.disabled = rowPage >= rowTotalPages - 1;
      pageInfo.textContent = `Pág. ${rowTotalPages === 0 ? 0 : rowPage + 1}/${rowTotalPages || 1}`;
      paginationBar.hidden = !hasMultiplePages;
    }

    function setCatalogPanelState(state, message = "") {
      if (state === "loading") {
        statusDiv.hidden = false;
        statusDiv.dataset.catalogState = "loading";
        statusDiv.textContent = message || "Cargando catálogo…";
        errorDiv.hidden = true;
        paginationBar.hidden = true;
        return;
      }
      if (state === "error") {
        statusDiv.hidden = true;
        delete statusDiv.dataset.catalogState;
        statusDiv.textContent = "";
        errorDiv.hidden = false;
        errorSpan.textContent = message || "Error al cargar el catálogo de productos.";
        paginationBar.hidden = true;
        return;
      }
      if (state === "empty") {
        statusDiv.hidden = false;
        statusDiv.dataset.catalogState = "empty";
        statusDiv.textContent = message || "No hay productos activos en el catálogo.";
        errorDiv.hidden = true;
        paginationBar.hidden = true;
        return;
      }
      statusDiv.hidden = true;
      delete statusDiv.dataset.catalogState;
      statusDiv.textContent = "";
      errorDiv.hidden = true;
      updatePaginationControls();
    }

    if (isLoadingProducts) {
      setCatalogPanelState("loading");
    } else if (catalogProductsError) {
      setCatalogPanelState("error", catalogProductsError.message);
    } else if (catalogProductsLoaded && catalogProducts.length === 0) {
      setCatalogPanelState("empty");
    } else {
      setCatalogPanelState("results");
    }

    if (initialData.productId) {
      const initialProduct = catalogProducts.find((p) => p.id === initialData.productId);
      if (initialProduct) {
        selectedProductData = {
          id: initialProduct.id,
          name: initialProduct.name,
          sku: initialProduct.sku || "",
          unitOfMeasure: initialProduct.unitOfMeasure || "UNIDAD",
          requiresBatch: Boolean(initialProduct.requiresBatch)
        };
      } else {
        selectedProductData = {
          id: initialData.productId,
          name: initialData.medicationName || "Producto de catálogo",
          sku: "",
          unitOfMeasure: "UNIDAD",
          requiresBatch: true
        };
      }
    }

    function renderRowProductOptions() {
      selectProduct.innerHTML = "";

      const optExternal = document.createElement("option");
      optExternal.value = "";
      optExternal.textContent = "Buscar y seleccionar producto del catálogo...";
      selectProduct.append(optExternal);

      if (selectedProductData && !rowCurrentProducts.some((p) => p.id === selectedProductData.id)) {
        const opt = document.createElement("option");
        opt.value = selectedProductData.id;
        opt.textContent = `${selectedProductData.name} (${selectedProductData.sku || "Sin SKU"}) — ${selectedProductData.unitOfMeasure || "UNIDAD"} [Seleccionado]`;
        opt.dataset.name = selectedProductData.name;
        opt.dataset.uom = selectedProductData.unitOfMeasure || "UNIDAD";
        opt.dataset.requiresBatch = String(selectedProductData.requiresBatch);
        selectProduct.append(opt);
      }

      for (const prod of rowCurrentProducts) {
        if (selectedProductData && prod.id === selectedProductData.id && selectProduct.querySelector(`option[value="${prod.id}"]`)) {
          continue;
        }
        const opt = document.createElement("option");
        opt.value = prod.id;
        opt.textContent = `${prod.name} (${prod.sku || "Sin SKU"}) — ${prod.unitOfMeasure || "UNIDAD"}`;
        opt.dataset.name = prod.name;
        opt.dataset.uom = prod.unitOfMeasure || "UNIDAD";
        opt.dataset.requiresBatch = String(prod.requiresBatch);
        selectProduct.append(opt);
      }

      if (selectedProductData) {
        selectProduct.value = selectedProductData.id;
      } else {
        selectProduct.value = "";
      }
    }

    async function loadRowProducts(query = rowQuery, page = rowPage) {
      if (!client) return;
      rowCatalogLoadId++;
      const thisLoadId = rowCatalogLoadId;
      const thisSessionEpoch = sessionEpoch;
      const thisConsultationId = currentConsultation?.id;

      setCatalogPanelState("loading");

      try {
        const q = (query || "").trim();
        rowQuery = q;
        rowPage = page;
        const params = new URLSearchParams();
        params.set("active", "true");
        params.set("page", String(page));
        params.set("size", String(rowPageSize));
        params.set("sortBy", "name");
        params.set("direction", "asc");
        if (q) {
          params.set("query", q);
        }
        const response = await client.requestJson(`/api/v1/products?${params.toString()}`);

        if (
          !row.isConnected ||
          thisSessionEpoch !== sessionEpoch ||
          thisConsultationId !== currentConsultation?.id ||
          thisLoadId !== rowCatalogLoadId
        ) {
          return;
        }

        let items = [];
        let totalPages = 1;
        let totalElements = 0;
        if (Array.isArray(response?.content)) {
          items = response.content;
          totalPages = response.totalPages || 1;
          totalElements = response.totalElements || items.length;
        } else if (Array.isArray(response?.items)) {
          items = response.items;
          totalPages = response.totalPages || 1;
          totalElements = response.totalElements || items.length;
        } else if (Array.isArray(response)) {
          items = response;
          totalPages = 1;
          totalElements = items.length;
        }

        rowQuery = q;
        rowPage = page;
        rowTotalPages = totalPages;
        rowTotalElements = totalElements;
        rowCurrentProducts = items;

        if (items.length === 0) {
          setCatalogPanelState(
            "empty",
            q
              ? "No se encontraron productos en el catálogo para esta búsqueda."
              : "No hay productos activos en el catálogo."
          );
        } else {
          setCatalogPanelState("results");
        }

        if (rowQuery === "" && rowPage === 0) {
          catalogProducts = items;
          catalogTotalPages = totalPages;
          catalogTotalElements = totalElements;
          catalogProductsLoaded = true;
          catalogProductsError = null;
          if (elements.prescriptionItemsContainer) {
            const rows = elements.prescriptionItemsContainer.querySelectorAll(".pc-prescription-item-row");
            rows.forEach((r) => {
              if (r !== row && typeof r._syncWithCatalogInitialPage === "function") {
                r._syncWithCatalogInitialPage(items, totalPages, totalElements);
              }
            });
          }
        }

        renderRowProductOptions();
      } catch (err) {
        if (
          !row.isConnected ||
          thisSessionEpoch !== sessionEpoch ||
          thisConsultationId !== currentConsultation?.id ||
          thisLoadId !== rowCatalogLoadId
        ) {
          return;
        }
        setCatalogPanelState("error", err?.message || "Error al cargar el catálogo de productos.");
      }
    }

    row._syncWithCatalogInitialPage = (products, totalPages, totalElements) => {
      if (rowQuery === "" && rowPage === 0) {
        rowCurrentProducts = [...products];
        rowTotalPages = totalPages;
        rowTotalElements = totalElements;
        setCatalogPanelState("results");
        renderRowProductOptions();
      }
    };

    row._onCatalogInitialLoadStart = () => {
      if (rowQuery === "" && rowPage === 0) {
        setCatalogPanelState("loading");
      }
    };

    row._onCatalogInitialLoadEmpty = () => {
      if (rowQuery === "" && rowPage === 0) {
        rowCurrentProducts = [];
        rowTotalPages = 1;
        rowTotalElements = 0;
        setCatalogPanelState("empty");
        renderRowProductOptions();
      }
    };

    row._onCatalogInitialLoadError = (err) => {
      if (rowQuery === "" && rowPage === 0) {
        setCatalogPanelState("error", err?.message || "Error al cargar el catálogo de productos.");
      }
    };

    searchBtn.addEventListener("click", () => {
      loadRowProducts(searchInput.value.trim(), 0);
    });
    searchInput.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter") {
        evt.preventDefault();
        loadRowProducts(searchInput.value.trim(), 0);
      }
    });
    prevBtn.addEventListener("click", () => {
      if (rowPage > 0) {
        loadRowProducts(rowQuery, rowPage - 1);
      }
    });
    nextBtn.addEventListener("click", () => {
      if (rowPage < rowTotalPages - 1) {
        loadRowProducts(rowQuery, rowPage + 1);
      }
    });
    retryBtn.addEventListener("click", () => {
      loadRowProducts(rowQuery, rowPage);
    });

    renderRowProductOptions();
    updatePaginationControls();

    // 1. Medication name
    const colName = document.createElement("div");
    colName.className = "col-12 col-md-6 pc-prescription-item-name-col";
    const labelName = document.createElement("label");
    labelName.className = "form-label small fw-semibold mb-1";
    labelName.innerHTML = 'Medicamento <span class="text-danger">*</span>';
    const inputName = document.createElement("input");
    inputName.type = "text";
    inputName.className = "form-control form-control-sm pc-prescription-item-name";
    inputName.maxLength = 200;
    inputName.placeholder = "Ej: Amoxicilina + Ác. Clavulánico 250 mg";
    inputName.required = true;
    inputName.id = `prescription-item-${itemId}-name`;
    labelName.htmlFor = inputName.id;
    inputName.value = initialData.medicationName || "";
    colName.append(labelName, inputName);

    let lastAutoCompletedName = null;
    let isNameManuallyEdited = false;

    if (initialData.medicationName) {
      if (selectedProductData && selectedProductData.name === initialData.medicationName) {
        lastAutoCompletedName = initialData.medicationName;
        isNameManuallyEdited = false;
      } else {
        isNameManuallyEdited = true;
      }
    }

    inputName.addEventListener("input", () => {
      const val = inputName.value.trim();
      if (!val) {
        isNameManuallyEdited = false;
        lastAutoCompletedName = null;
      } else if (val === (lastAutoCompletedName || "").trim()) {
        isNameManuallyEdited = false;
      } else {
        isNameManuallyEdited = true;
      }
    });

    // 2. Quantity (dispense quantity for catalog product)
    const colQty = document.createElement("div");
    colQty.className = "col-12 col-sm-4 col-md-4 pc-prescription-item-quantity-col";
    const labelQty = document.createElement("label");
    labelQty.className = "form-label small fw-semibold mb-1";
    labelQty.innerHTML = 'Cantidad <span class="text-danger">*</span>';
    const inputQty = document.createElement("input");
    inputQty.type = "number";
    inputQty.step = "0.001";
    inputQty.min = "0.001";
    inputQty.className = "form-control form-control-sm pc-prescription-item-quantity";
    inputQty.placeholder = "0.000";
    inputQty.id = `prescription-item-${itemId}-quantity`;
    labelQty.htmlFor = inputQty.id;
    inputQty.value = initialData.quantity != null ? initialData.quantity : (initialData.dispenseQuantity != null ? initialData.dispenseQuantity : "");
    colQty.append(labelQty, inputQty);

    // 3. Batch selector (for catalog product)
    const colBatch = document.createElement("div");
    colBatch.className = "col-12 col-sm-8 col-md-8 pc-prescription-item-batch-col";
    const labelBatch = document.createElement("label");
    labelBatch.className = "form-label small fw-semibold mb-1 d-flex justify-content-between align-items-center";
    labelBatch.innerHTML = '<span>Lote</span>';
    const stockBadge = document.createElement("span");
    stockBadge.id = `prescription-item-${itemId}-stock-badge`;
    stockBadge.className = "badge text-bg-light border pc-prescription-item-stock-badge";
    stockBadge.hidden = true;
    labelBatch.append(stockBadge);

    const selectBatch = document.createElement("select");
    selectBatch.className = "form-select form-select-sm pc-prescription-item-batch";
    selectBatch.id = `prescription-item-${itemId}-batch`;
    labelBatch.htmlFor = selectBatch.id;
    const optFefo = document.createElement("option");
    optFefo.value = "";
    optFefo.textContent = "Automático (FEFO)";
    selectBatch.append(optFefo);
    colBatch.append(labelBatch, selectBatch);

    // 4. Dosage
    const colDose = document.createElement("div");
    colDose.className = "col-12 col-md-6 pc-prescription-item-dosage-col";
    const labelDose = document.createElement("label");
    labelDose.className = "form-label small fw-semibold mb-1";
    labelDose.innerHTML = 'Dosis <span class="text-danger">*</span>';
    const inputDose = document.createElement("input");
    inputDose.type = "text";
    inputDose.className = "form-control form-control-sm pc-prescription-item-dosage";
    inputDose.maxLength = 100;
    inputDose.placeholder = "Ej: 1 tableta";
    inputDose.required = true;
    inputDose.id = `prescription-item-${itemId}-dosage`;
    labelDose.htmlFor = inputDose.id;
    inputDose.value = initialData.dosage || "";
    colDose.append(labelDose, inputDose);

    // 5. Frequency
    const colFreq = document.createElement("div");
    colFreq.className = "col-12 col-sm-6 col-md-4 pc-prescription-item-frequency-col";
    const labelFreq = document.createElement("label");
    labelFreq.className = "form-label small fw-semibold mb-1";
    labelFreq.innerHTML = 'Frecuencia <span class="text-danger">*</span>';
    const inputFreq = document.createElement("input");
    inputFreq.type = "text";
    inputFreq.className = "form-control form-control-sm pc-prescription-item-frequency";
    inputFreq.maxLength = 100;
    inputFreq.placeholder = "Ej: Cada 12 horas";
    inputFreq.required = true;
    inputFreq.id = `prescription-item-${itemId}-frequency`;
    labelFreq.htmlFor = inputFreq.id;
    inputFreq.value = initialData.frequency || "";
    colFreq.append(labelFreq, inputFreq);

    // 6. Duration
    const colDur = document.createElement("div");
    colDur.className = "col-12 col-sm-6 col-md-4 pc-prescription-item-duration-col";
    const labelDur = document.createElement("label");
    labelDur.className = "form-label small fw-semibold mb-1";
    labelDur.innerHTML = 'Duración <span class="text-danger">*</span>';
    const inputDur = document.createElement("input");
    inputDur.type = "text";
    inputDur.className = "form-control form-control-sm pc-prescription-item-duration";
    inputDur.maxLength = 100;
    inputDur.placeholder = "Ej: 7 días";
    inputDur.required = true;
    inputDur.id = `prescription-item-${itemId}-duration`;
    labelDur.htmlFor = inputDur.id;
    inputDur.value = initialData.duration || "";
    colDur.append(labelDur, inputDur);

    // 7. Route
    const colRoute = document.createElement("div");
    colRoute.className = "col-12 col-md-4 pc-prescription-item-route-col";
    const labelRoute = document.createElement("label");
    labelRoute.className = "form-label small fw-semibold mb-1";
    labelRoute.innerHTML = 'Vía <span class="text-secondary fw-normal">(opcional)</span>';
    const inputRoute = document.createElement("input");
    inputRoute.type = "text";
    inputRoute.className = "form-control form-control-sm pc-prescription-item-route";
    inputRoute.maxLength = 50;
    inputRoute.placeholder = "Ej: Oral, Subcutánea";
    inputRoute.id = `prescription-item-${itemId}-route`;
    labelRoute.htmlFor = inputRoute.id;
    inputRoute.value = initialData.route || "";
    colRoute.append(labelRoute, inputRoute);

    // 8. Specific instructions
    const colInst = document.createElement("div");
    colInst.className = "col-12 pc-prescription-item-instructions-col";
    const labelInst = document.createElement("label");
    labelInst.className = "form-label small fw-semibold mb-1";
    labelInst.innerHTML = 'Indicaciones específicas <span class="text-secondary fw-normal">(opcional)</span>';
    const inputInst = document.createElement("input");
    inputInst.type = "text";
    inputInst.className = "form-control form-control-sm pc-prescription-item-instructions";
    inputInst.maxLength = 2000;
    inputInst.placeholder = "Ej: Administrar con alimento";
    inputInst.id = `prescription-item-${itemId}-instructions`;
    labelInst.htmlFor = inputInst.id;
    inputInst.value = initialData.instructions || initialData.specificInstructions || "";
    colInst.append(labelInst, inputInst);

    const controlsWithValidation = [inputName, inputQty, selectBatch, inputDose, inputFreq, inputDur, inputRoute, inputInst];
    controlsWithValidation.forEach((ctrl) => {
      const clearErr = () => {
        if (ctrl.getAttribute("aria-invalid") === "true") {
          clearControlError(ctrl, `${ctrl.id}-error`);
        }
      };
      ctrl.addEventListener("input", clearErr);
      ctrl.addEventListener("change", clearErr);
    });

    let rowSelectionEpoch = 0;

    async function updateProductSelectionState() {
      rowSelectionEpoch++;
      const thisRowEpoch = rowSelectionEpoch;
      const thisSessionEpoch = sessionEpoch;
      const thisConsultationId = currentConsultation?.id;
      const thisBranchId = currentConsultation?.branchId;
      const selectedProductId = selectProduct.value;

      // Limpia inmediatamente las opciones del producto anterior
      selectBatch.replaceChildren(optFefo);
      selectBatch.value = "";

      if (selectedProductId) {
        colQty.hidden = false;
        colBatch.hidden = false;
        inputQty.disabled = false;
        selectBatch.disabled = false;
        inputQty.removeAttribute("tabindex");
        selectBatch.removeAttribute("tabindex");
        inputQty.required = true;

        const selectedOpt = selectProduct.selectedOptions[0];
        const catalogProductName = selectedOpt?.dataset?.name || "";
        if (catalogProductName) {
          const currentName = inputName.value.trim();
          if (!currentName || !isNameManuallyEdited || currentName === (lastAutoCompletedName || "").trim()) {
            inputName.value = catalogProductName;
            lastAutoCompletedName = catalogProductName;
            isNameManuallyEdited = false;
          }
        }
        if (thisBranchId && client) {
          stockBadge.hidden = false;
          stockBadge.textContent = "Consultando...";
          try {
            const avail = await client.requestJson(
              `/api/v1/inventory/branches/${encodeURIComponent(thisBranchId)}/products/${encodeURIComponent(selectedProductId)}/availability`
            );
            // Descartar respuestas obsoletas (cambio de producto, sesión, consulta o eliminación de fila)
            if (
              thisSessionEpoch !== sessionEpoch ||
              thisRowEpoch !== rowSelectionEpoch ||
              !row.isConnected ||
              currentConsultation?.id !== thisConsultationId ||
              selectProduct.value !== selectedProductId
            ) {
              return;
            }

            stockBadge.textContent = `Stock: ${avail?.currentStock != null ? avail.currentStock : "0"}`;
            if (Array.isArray(avail?.availableBatches)) {
              selectBatch.replaceChildren(optFefo);
              for (const b of avail.availableBatches) {
                const bOpt = document.createElement("option");
                bOpt.value = b.id;
                bOpt.textContent = `${b.batchNumber} (Vence: ${b.expirationDate || "N/A"} — Disp: ${b.availableQuantity})`;
                selectBatch.append(bOpt);
              }
              if (initialData.specifiedBatchId || initialData.batchId) {
                selectBatch.value = initialData.specifiedBatchId || initialData.batchId;
              }
            }
          } catch {
            // Descartar respuestas fallidas obsoletas
            if (
              thisSessionEpoch !== sessionEpoch ||
              thisRowEpoch !== rowSelectionEpoch ||
              !row.isConnected ||
              currentConsultation?.id !== thisConsultationId ||
              selectProduct.value !== selectedProductId
            ) {
              return;
            }
            stockBadge.textContent = "Stock no disponible";
          }
        }
      } else {
        // Cambio a medicamento externo
        colQty.hidden = true;
        colBatch.hidden = true;
        inputQty.disabled = true;
        selectBatch.disabled = true;
        inputQty.tabIndex = -1;
        selectBatch.tabIndex = -1;
        inputQty.required = false;
        inputQty.value = "";
        selectBatch.value = "";
        stockBadge.hidden = true;
        clearControlError(inputQty, `${inputQty.id}-error`);
        clearControlError(selectBatch, `${selectBatch.id}-error`);
      }
    }

    function setOriginMode(mode) {
      const isExternal = mode === "external";
      originCatalogBtn.classList.toggle("is-active", !isExternal);
      originExternalBtn.classList.toggle("is-active", isExternal);
      originCatalogBtn.setAttribute("aria-pressed", String(!isExternal));
      originExternalBtn.setAttribute("aria-pressed", String(isExternal));
      catalogPanel.hidden = isExternal;
      if (isExternal) {
        selectedProductData = null;
        selectProduct.value = "";
        updateProductSelectionState();
      }
    }

    originCatalogBtn.addEventListener("click", () => {
      setOriginMode("catalog");
    });
    originExternalBtn.addEventListener("click", () => {
      setOriginMode("external");
    });
    switchExternalBtn.addEventListener("click", () => {
      setOriginMode("external");
    });

    selectProduct.addEventListener("change", () => {
      const selectedId = selectProduct.value;
      if (!selectedId) {
        selectedProductData = null;
      } else {
        setOriginMode("catalog");
        const found = rowCurrentProducts.find((p) => p.id === selectedId) ||
          (selectedProductData && selectedProductData.id === selectedId ? selectedProductData : null);
        if (found) {
          selectedProductData = {
            id: found.id,
            name: found.name,
            sku: found.sku || "",
            unitOfMeasure: found.unitOfMeasure || found.uom || "UNIDAD",
            requiresBatch: found.requiresBatch === true || found.requiresBatch === "true"
          };
        } else {
          const selectedOpt = selectProduct.selectedOptions[0];
          selectedProductData = {
            id: selectedId,
            name: selectedOpt?.dataset?.name || "Producto",
            sku: "",
            unitOfMeasure: selectedOpt?.dataset?.uom || "UNIDAD",
            requiresBatch: selectedOpt?.dataset?.requiresBatch === "true"
          };
        }
      }
      updateProductSelectionState();
    });
    registerRemoteSelectSearch(selectProduct, async (query) => {
      const params = new URLSearchParams({
        active: "true",
        page: "0",
        size: String(rowPageSize),
        sortBy: "name",
        direction: "asc",
        query
      });
      const response = await client.requestJson(`/api/v1/products?${params.toString()}`);
      const items = Array.isArray(response?.content)
        ? response.content
        : (Array.isArray(response?.items) ? response.items : (Array.isArray(response) ? response : []));
      for (const p of items) {
        if (p && p.id && !rowCurrentProducts.some((existing) => existing.id === p.id)) {
          rowCurrentProducts.push(p);
        }
      }
      return items
        .filter((p) => p && p.id && p.active !== false)
        .map((p) => ({
          value: p.id,
          label: `${p.name} (${p.sku || "Sin SKU"}) — ${p.unitOfMeasure || "UNIDAD"}`,
          title: p.name,
          subtitle: [p.sku ? `SKU: ${p.sku}` : "", p.unitOfMeasure || p.uom].filter(Boolean).join(" · "),
          initials: (p.name || "PR").trim().slice(0, 2).toUpperCase()
        }));
    });

    if (initialData.medicationName && !initialData.productId) {
      setOriginMode("external");
    } else {
      setOriginMode("catalog");
    }
    updateProductSelectionState();

    grid.append(colProduct, colName, colDose, colQty, colBatch, colFreq, colDur, colRoute, colInst);
    row.append(bodyWrap);

    elements.prescriptionItemsContainer.append(row);
    updatePrescriptionItemRowsState();
    return row;
  }

  function updatePrescriptionItemRowsState() {
    if (!elements.prescriptionItemsContainer) return;
    const rows = elements.prescriptionItemsContainer.querySelectorAll(".pc-prescription-item-row");
    const count = rows.length;
    rows.forEach((row, index) => {
      const itemNumber = index + 1;
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", `Medicamento ${itemNumber}`);

      const badge = row.querySelector(".pc-prescription-item-badge");
      if (badge) {
        badge.textContent = `Medicamento #${itemNumber}`;
      }
      const removeBtn = row.querySelector(".pc-prescription-item-remove-btn");
      if (removeBtn) {
        removeBtn.disabled = count <= 1;
        removeBtn.setAttribute("aria-label", `Eliminar Medicamento ${itemNumber}`);
        removeBtn.title = `Eliminar Medicamento ${itemNumber}`;
      }
      const searchInput = row.querySelector(".pc-prescription-item-search");
      if (searchInput) {
        searchInput.setAttribute("aria-label", `Buscar en catálogo para Medicamento ${itemNumber}`);
      }
      const searchBtn = row.querySelector(".pc-prescription-item-search-btn");
      if (searchBtn) {
        searchBtn.setAttribute("aria-label", `Buscar productos en catálogo para Medicamento ${itemNumber}`);
      }
      const navGroup = row.querySelector(".pc-prescription-item-pagination [role='group']");
      if (navGroup) {
        navGroup.setAttribute("aria-label", `Paginación de catálogo para Medicamento ${itemNumber}`);
      }
      const prevBtn = row.querySelector(".pc-prescription-item-prev-btn");
      if (prevBtn) {
        prevBtn.setAttribute("aria-label", `Página anterior de catálogo para Medicamento ${itemNumber}`);
      }
      const nextBtn = row.querySelector(".pc-prescription-item-next-btn");
      if (nextBtn) {
        nextBtn.setAttribute("aria-label", `Página siguiente de catálogo para Medicamento ${itemNumber}`);
      }
      const retryBtn = row.querySelector(".pc-prescription-item-catalog-retry-btn");
      if (retryBtn) {
        retryBtn.setAttribute("aria-label", `Reintentar carga de catálogo para Medicamento ${itemNumber}`);
      }
    });
  }

  function handleAddPrescriptionItemRow() {
    const row = addPrescriptionItemRow();
    const nameInput = row?.querySelector(".pc-prescription-item-name");
    nameInput?.focus({ preventScroll: true });
  }

  function updatePrescriptionInstructionsCounter() {
    const len = elements.prescriptionGeneralInstructions?.value.length ?? 0;
    if (elements.prescriptionInstructionsCounter) {
      elements.prescriptionInstructionsCounter.textContent = `${len} / 2000`;
    }
    if (len <= 2000 && elements.prescriptionGeneralInstructions?.getAttribute("aria-invalid") === "true") {
      clearControlError(elements.prescriptionGeneralInstructions, "prescription-general-instructions-error");
    }
  }

  function handleRetryPrescriptions() {
    if (currentConsultationId) {
      loadPrescriptions(currentConsultationId, activeRequestId);
    }
  }

  async function handlePrescriptionSubmit(event) {
    event.preventDefault();
    if (isReadOnly || !currentConsultationId || !currentConsultation || isSavingPrescription) return;
    if (!canUpdate || currentConsultation.status !== "BORRADOR") return;

    resetPrescriptionAlerts();
    clearPrescriptionValidationErrors();

    const rows = elements.prescriptionItemsContainer?.querySelectorAll(".pc-prescription-item-row") || [];
    if (rows.length === 0) {
      showPrescriptionValidation("Debe registrar al menos un medicamento en la prescripción.");
      return;
    }

    const items = [];
    let firstInvalidInput = null;

    rows.forEach((row) => {
      const prodSelect = row.querySelector(".pc-prescription-item-product");
      const nameInput = row.querySelector(".pc-prescription-item-name");
      const qtyInput = row.querySelector(".pc-prescription-item-quantity");
      const batchSelect = row.querySelector(".pc-prescription-item-batch");
      const doseInput = row.querySelector(".pc-prescription-item-dosage");
      const freqInput = row.querySelector(".pc-prescription-item-frequency");
      const durInput = row.querySelector(".pc-prescription-item-duration");
      const routeInput = row.querySelector(".pc-prescription-item-route");
      const instInput = row.querySelector(".pc-prescription-item-instructions");

      const productIdVal = prodSelect?.value || null;
      const nameVal = nameInput?.value.trim() ?? "";
      const doseVal = doseInput?.value.trim() ?? "";
      const freqVal = freqInput?.value.trim() ?? "";
      const durVal = durInput?.value.trim() ?? "";
      const routeVal = routeInput?.value.trim() ?? "";
      const instVal = instInput?.value.trim() ?? "";

      let rowHasError = false;
      let qtyVal = null;
      let batchIdVal = null;

      if (productIdVal) {
        const rawQty = qtyInput?.value != null ? String(qtyInput.value).trim() : "";
        const parsedQty = parseFloat(rawQty);
        if (!rawQty || isNaN(parsedQty) || parsedQty <= 0) {
          setControlError(qtyInput, `${qtyInput.id}-error`, "La cantidad debe ser mayor a 0.");
          rowHasError = true;
          if (!firstInvalidInput) firstInvalidInput = qtyInput;
        } else {
          const parts = rawQty.split(".");
          if (parts.length > 1 && parts[1].length > 3) {
            setControlError(qtyInput, `${qtyInput.id}-error`, "La cantidad debe tener como máximo 3 decimales.");
            rowHasError = true;
            if (!firstInvalidInput) firstInvalidInput = qtyInput;
          } else {
            qtyVal = parsedQty;
          }
        }
        batchIdVal = batchSelect?.value || null;
      }

      if (!nameVal || nameVal.length > 200) {
        setControlError(
          nameInput,
          `${nameInput.id}-error`,
          !nameVal ? "El nombre del medicamento es obligatorio." : "El nombre no debe exceder 200 caracteres."
        );
        rowHasError = true;
        if (!firstInvalidInput) firstInvalidInput = nameInput;
      }
      if (!doseVal || doseVal.length > 100) {
        setControlError(
          doseInput,
          `${doseInput.id}-error`,
          !doseVal ? "La dosis es obligatoria." : "La dosis no debe exceder 100 caracteres."
        );
        rowHasError = true;
        if (!firstInvalidInput) firstInvalidInput = doseInput;
      }
      if (!freqVal || freqVal.length > 100) {
        setControlError(
          freqInput,
          `${freqInput.id}-error`,
          !freqVal ? "La frecuencia es obligatoria." : "La frecuencia no debe exceder 100 caracteres."
        );
        rowHasError = true;
        if (!firstInvalidInput) firstInvalidInput = freqInput;
      }
      if (!durVal || durVal.length > 100) {
        setControlError(
          durInput,
          `${durInput.id}-error`,
          !durVal ? "La duración es obligatoria." : "La duración no debe exceder 100 caracteres."
        );
        rowHasError = true;
        if (!firstInvalidInput) firstInvalidInput = durInput;
      }
      if (routeVal.length > 50) {
        setControlError(routeInput, `${routeInput.id}-error`, "La vía no debe exceder 50 caracteres.");
        rowHasError = true;
        if (!firstInvalidInput) firstInvalidInput = routeInput;
      }
      if (instVal.length > 2000) {
        setControlError(instInput, `${instInput.id}-error`, "Las indicaciones específicas no deben exceder 2000 caracteres.");
        rowHasError = true;
        if (!firstInvalidInput) firstInvalidInput = instInput;
      }

      if (!rowHasError) {
        const itemObj = {
          medicationName: nameVal,
          dosage: doseVal,
          frequency: freqVal,
          duration: durVal,
          route: routeVal || null,
          instructions: instVal || null
        };
        if (productIdVal) {
          itemObj.productId = productIdVal;
          itemObj.quantity = qtyVal;
          if (batchIdVal) {
            itemObj.batchId = batchIdVal;
          }
        }
        items.push(itemObj);
      }
    });

    const genInstVal = elements.prescriptionGeneralInstructions?.value.trim() ?? "";
    if (genInstVal.length > 2000) {
      setControlError(
        elements.prescriptionGeneralInstructions,
        "prescription-general-instructions-error",
        "Las indicaciones generales no deben exceder los 2000 caracteres."
      );
      if (!firstInvalidInput) firstInvalidInput = elements.prescriptionGeneralInstructions;
      showPrescriptionValidation("Las indicaciones generales no deben exceder los 2000 caracteres.");
      firstInvalidInput?.focus({ preventScroll: true });
      return;
    }

    if (firstInvalidInput || items.length !== rows.length) {
      showPrescriptionValidation("Por favor completa todos los campos obligatorios de cada medicamento.");
      firstInvalidInput?.focus({ preventScroll: true });
      return;
    }

    const payload = {
      idempotencyKey: currentPrescriptionIdempotencyKey,
      generalInstructions: genInstVal || null,
      items
    };

    const submissionRequestId = activeRequestId;
    const targetConsultationId = currentConsultationId;
    setSavingPrescriptionState(true);

    try {
      await client.requestJson(
        `/api/v1/consultations/${encodeURIComponent(targetConsultationId)}/prescriptions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }
      );

      if (submissionRequestId !== activeRequestId || targetConsultationId !== currentConsultationId) {
        return;
      }

      resetPrescriptionForm();
      showPrescriptionNotice("Prescripción médica emitida correctamente.");
      await loadPrescriptions(targetConsultationId, submissionRequestId);
      elements.prescriptionNotice?.focus({ preventScroll: true });
    } catch (error) {
      if (submissionRequestId !== activeRequestId || targetConsultationId !== currentConsultationId) {
        return;
      }

      const message = (error instanceof ApiRequestError && error.message)
        ? error.message
        : "No fue posible emitir la prescripción médica.";
      const correlationSuffix = (error instanceof ApiRequestError && error.correlationId)
        ? ` (ID de correlación: ${error.correlationId})`
        : "";

      if (error instanceof ApiRequestError && error.status === 409) {
        if (error.code === "INVALID_CONSULTATION_STATUS") {
          if (currentConsultation) {
            currentConsultation.status = "CONFLICTO";
          }
          setFormEditable(false);
        }
        showPrescriptionError(message, correlationSuffix);
        elements.prescriptionError?.focus({ preventScroll: true });
        return;
      }

      showPrescriptionError(message, correlationSuffix);
      elements.prescriptionError?.focus({ preventScroll: true });
    } finally {
      if (submissionRequestId === activeRequestId && targetConsultationId === currentConsultationId) {
        setSavingPrescriptionState(false);
      }
    }
  }

  function setSavingPrescriptionState(saving) {
    isSavingPrescription = saving;
    if (elements.prescriptionSubmitButton) elements.prescriptionSubmitButton.disabled = saving;
    if (elements.prescriptionSubmitSpinner) elements.prescriptionSubmitSpinner.hidden = !saving;
    if (elements.prescriptionCancelButton) elements.prescriptionCancelButton.disabled = saving;
    if (elements.prescriptionAddItemRowButton) elements.prescriptionAddItemRowButton.disabled = saving;
    if (elements.prescriptionSubmitLabel) {
      elements.prescriptionSubmitLabel.textContent = saving ? "Emitiendo..." : "Emitir prescripción";
    }
    updateFinalizeButtonState();
  }

  function resetPrescriptionAlerts() {
    if (elements.prescriptionNotice) elements.prescriptionNotice.hidden = true;
    if (elements.prescriptionError) elements.prescriptionError.hidden = true;
    if (elements.prescriptionValidation) elements.prescriptionValidation.hidden = true;
    if (elements.prescriptionsLoadError) elements.prescriptionsLoadError.hidden = true;
  }

  function clearPrescriptionValidationErrors() {
    const rows = elements.prescriptionItemsContainer?.querySelectorAll(".pc-prescription-item-row") || [];
    rows.forEach(row => {
      row.querySelectorAll(".pc-prescription-item-error").forEach(el => el.remove());
      row.querySelectorAll("input, select").forEach(control => {
        control.removeAttribute("aria-invalid");
        control.classList.remove("is-invalid");
        const describedBy = (control.getAttribute("aria-describedby") || "")
          .split(/\s+/)
          .filter(Boolean)
          .filter(id => !id.endsWith("-error"));
        if (describedBy.length > 0) {
          control.setAttribute("aria-describedby", describedBy.join(" "));
        } else {
          control.removeAttribute("aria-describedby");
        }
      });
    });

    const genInstError = document.getElementById("prescription-general-instructions-error");
    if (genInstError) genInstError.remove();
    if (elements.prescriptionGeneralInstructions) {
      elements.prescriptionGeneralInstructions.removeAttribute("aria-invalid");
      elements.prescriptionGeneralInstructions.classList.remove("is-invalid");
      const describedBy = (elements.prescriptionGeneralInstructions.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter(Boolean)
        .filter(id => id !== "prescription-general-instructions-error");
      if (describedBy.length > 0) {
        elements.prescriptionGeneralInstructions.setAttribute("aria-describedby", describedBy.join(" "));
      } else {
        elements.prescriptionGeneralInstructions.removeAttribute("aria-describedby");
      }
    }

    if (elements.prescriptionValidation) elements.prescriptionValidation.hidden = true;
  }

  function showPrescriptionNotice(message) {
    if (elements.prescriptionNotice) {
      elements.prescriptionNotice.hidden = true;
      elements.prescriptionNotice.textContent = "";
    }
    showToast({ variant: "success", message, document });
  }

  function showPrescriptionError(message, correlation) {
    if (elements.prescriptionErrorMessage) elements.prescriptionErrorMessage.textContent = message;
    if (elements.prescriptionErrorCorrelation) {
      elements.prescriptionErrorCorrelation.textContent = correlation;
      elements.prescriptionErrorCorrelation.hidden = !correlation;
    }
    if (elements.prescriptionError) elements.prescriptionError.hidden = false;
  }

  function showPrescriptionValidation(message) {
    if (elements.prescriptionValidationMessage) elements.prescriptionValidationMessage.textContent = message;
    if (elements.prescriptionValidation) elements.prescriptionValidation.hidden = false;
  }

  function renderAddendums(addendums) {
    const items = Array.isArray(addendums) ? addendums : [];
    if (elements.addendumsCounter) {
      elements.addendumsCounter.textContent = String(items.length);
    }
    if (!elements.addendumsList || !elements.addendumsEmpty) return;
    if (items.length === 0) {
      elements.addendumsList.hidden = true;
      elements.addendumsList.replaceChildren();
      elements.addendumsEmpty.hidden = false;
      return;
    }
    elements.addendumsEmpty.hidden = true;
    elements.addendumsList.hidden = false;
    elements.addendumsList.replaceChildren();

    for (const item of items) {
      const card = document.createElement("div");
      card.className = "border rounded-3 p-2.5 bg-body-tertiary";

      const meta = document.createElement("div");
      meta.className = "d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1";

      const authorEl = document.createElement("strong");
      authorEl.className = "small text-body";
      authorEl.textContent = item.authorFullName || "Profesional";

      const dateEl = document.createElement("span");
      dateEl.className = "small text-secondary pc-data-mono";
      dateEl.textContent = formatContextDate(item.createdAt);

      meta.append(authorEl, dateEl);

      const reasonEl = document.createElement("div");
      reasonEl.className = "small fw-semibold text-primary-emphasis mb-1";
      reasonEl.textContent = `Motivo: ${item.reason}`;

      const contentEl = document.createElement("div");
      contentEl.className = "small text-body-secondary";
      contentEl.textContent = item.content;

      card.append(meta, reasonEl, contentEl);
      elements.addendumsList.append(card);
    }
  }

  function openAddendumDialog() {
    if (!elements.addendumDialog || !canCreateAddendum || currentConsultation?.status !== "FINALIZADA") {
      return;
    }
    clearAddendumErrors();
    if (elements.addendumReasonInput) elements.addendumReasonInput.value = "";
    if (elements.addendumContentInput) elements.addendumContentInput.value = "";
    if (elements.addendumContentCounter) elements.addendumContentCounter.textContent = "0 / 4000";
    if (elements.addendumNotice) elements.addendumNotice.hidden = true;
    if (typeof elements.addendumDialog.showModal === "function") {
      elements.addendumDialog.showModal();
    } else {
      elements.addendumDialog.hidden = false;
      elements.addendumDialog.setAttribute("open", "");
    }
    elements.addendumReasonInput?.focus({ preventScroll: true });
  }

  function closeAddendumDialog() {
    if (!elements.addendumDialog) return;
    clearAddendumErrors();
    if (typeof elements.addendumDialog.close === "function" && elements.addendumDialog.open) {
      elements.addendumDialog.close();
    } else {
      elements.addendumDialog.hidden = true;
      elements.addendumDialog.removeAttribute("open");
    }
  }

  function clearAddendumErrors() {
    if (elements.addendumDialogError) elements.addendumDialogError.hidden = true;
    if (elements.addendumDialogErrorMessage) elements.addendumDialogErrorMessage.textContent = "";
    if (elements.addendumDialogErrorCorrelation) elements.addendumDialogErrorCorrelation.hidden = true;
    [elements.addendumReasonError, elements.addendumContentError].forEach((el) => {
      if (el) {
        el.hidden = true;
        el.textContent = "";
      }
    });
  }

  async function handleAddendumSubmit() {
    if (!currentConsultationId || !canCreateAddendum || currentConsultation?.status !== "FINALIZADA" || isSavingAddendum) {
      return;
    }
    clearAddendumErrors();
    const reason = (elements.addendumReasonInput?.value || "").trim();
    const content = (elements.addendumContentInput?.value || "").trim();

    if (!reason) {
      if (elements.addendumReasonError) {
        elements.addendumReasonError.textContent = "La justificación de la adenda es obligatoria.";
        elements.addendumReasonError.hidden = false;
      }
      elements.addendumReasonInput?.focus();
      return;
    }
    if (!content) {
      if (elements.addendumContentError) {
        elements.addendumContentError.textContent = "El contenido de la adenda es obligatorio.";
        elements.addendumContentError.hidden = false;
      }
      elements.addendumContentInput?.focus();
      return;
    }

    isSavingAddendum = true;
    if (elements.addendumSubmitButton) elements.addendumSubmitButton.disabled = true;
    if (elements.addendumSubmitSpinner) elements.addendumSubmitSpinner.hidden = false;

    try {
      const created = await client.requestJson(
        `/api/v1/consultations/${encodeURIComponent(currentConsultationId)}/addendums`,
        { method: "POST", body: JSON.stringify({ reason, content }) }
      );
      currentAddendums = [...currentAddendums, created];
      renderAddendums(currentAddendums);
      closeAddendumDialog();
      if (elements.addendumNotice) {
        elements.addendumNotice.hidden = true;
        elements.addendumNotice.textContent = "";
      }
      showToast({
        variant: "success",
        message: "Adenda clínica registrada correctamente sin alterar la consulta original.",
        document
      });
    } catch (error) {
      if (elements.addendumDialogError && elements.addendumDialogErrorMessage) {
        elements.addendumDialogErrorMessage.textContent = error instanceof ApiRequestError
          ? error.message
          : "No fue posible registrar la adenda clínica.";
        if (elements.addendumDialogErrorCorrelation) {
          const corr = error instanceof ApiRequestError ? error.correlationId : "";
          elements.addendumDialogErrorCorrelation.textContent = corr ? `Código de seguimiento: ${corr}` : "";
          elements.addendumDialogErrorCorrelation.hidden = !corr;
        }
        elements.addendumDialogError.hidden = false;
      }
    } finally {
      isSavingAddendum = false;
      if (elements.addendumSubmitButton) elements.addendumSubmitButton.disabled = false;
      if (elements.addendumSubmitSpinner) elements.addendumSubmitSpinner.hidden = true;
    }
  }

  return {
    sessionReady,
    sessionEnded,
    openEvaluation,
    destroy
  };
}

function findElements(document) {
  const view = document.querySelector("#consultation-evaluation-view");
  if (!view) return null;

  return {
    view,
    backButton: document.querySelector("#consultation-evaluation-back-button"),
    cancelButton: document.querySelector("#evaluation-cancel-button"),
    finalizeButton: document.querySelector("#evaluation-finalize-button"),
    finalizeLabel: document.querySelector("#evaluation-finalize-label"),
    finalizeSpinner: document.querySelector("#evaluation-finalize-spinner"),
    finalizeDialog: document.querySelector("#evaluation-finalize-dialog"),
    finalizeDialogError: document.querySelector("#evaluation-finalize-dialog-error"),
    finalizeDialogErrorMessage: document.querySelector("#evaluation-finalize-dialog-error-message"),
    finalizeCancelButton: document.querySelector("#evaluation-finalize-cancel-button"),
    finalizeConfirmButton: document.querySelector("#evaluation-finalize-confirm-button"),
    finalizeConfirmLabel: document.querySelector("#evaluation-finalize-confirm-label"),
    finalizeConfirmSpinner: document.querySelector("#evaluation-finalize-confirm-spinner"),
    saveButton: document.querySelector("#evaluation-save-button"),
    saveLabel: document.querySelector("#evaluation-save-label"),
    saveSpinner: document.querySelector("#evaluation-save-spinner"),
    form: document.querySelector("#consultation-evaluation-form"),
    loadingState: document.querySelector("#evaluation-loading-state"),
    contentContainer: document.querySelector("#evaluation-content-container"),
    forbidden: document.querySelector("#evaluation-forbidden"),
    notFound: document.querySelector("#evaluation-not-found"),
    notice: document.querySelector("#evaluation-notice"),
    error: document.querySelector("#evaluation-error"),
    errorMessage: document.querySelector("#evaluation-error-message"),
    errorCorrelation: document.querySelector("#evaluation-error-correlation"),
    validationSummary: document.querySelector("#evaluation-validation"),
    validationMessage: document.querySelector("#evaluation-validation-message"),
    contextPatient: document.querySelector("#evaluation-context-patient"),
    contextAvatar: document.querySelector("#evaluation-context-avatar"),
    contextVeterinarian: document.querySelector("#evaluation-context-veterinarian"),
    contextBranch: document.querySelector("#evaluation-context-branch"),
    contextStatus: document.querySelector("#evaluation-context-status"),
    contextSubmeta: document.querySelector("#evaluation-context-submeta"),
    medicalAlertsBanner: document.querySelector("#evaluation-medical-alerts-banner"),
    allergiesRow: document.querySelector("#evaluation-allergies-row"),
    allergiesValue: document.querySelector("#evaluation-allergies-value"),
    alertsRow: document.querySelector("#evaluation-alerts-row"),
    alertsValue: document.querySelector("#evaluation-alerts-value"),
    noAlerts: document.querySelector("#evaluation-no-alerts"),
    consultationIdInput: document.querySelector("#evaluation-consultation-id"),
    reasonInput: document.querySelector("#evaluation-reason"),
    reasonCounter: document.querySelector("#evaluation-reason-counter"),
    anamnesisInput: document.querySelector("#evaluation-anamnesis"),
    physicalExamInput: document.querySelector("#evaluation-physical-exam"),
    temperatureInput: document.querySelector("#evaluation-temperature"),
    weightInput: document.querySelector("#evaluation-weight"),
    heartRateInput: document.querySelector("#evaluation-heart-rate"),
    respiratoryRateInput: document.querySelector("#evaluation-respiratory-rate"),
    crtInput: document.querySelector("#evaluation-crt"),
    mucousInput: document.querySelector("#evaluation-mucous-membranes"),
    observationsInput: document.querySelector("#evaluation-observations"),
    diagnosesSection: document.querySelector("#evaluation-diagnoses-section"),
    diagnosesCounter: document.querySelector("#evaluation-diagnoses-counter"),
    diagnosesList: document.querySelector("#evaluation-diagnoses-list"),
    diagnosesLoading: document.querySelector("#evaluation-diagnoses-loading"),
    diagnosesLoadError: document.querySelector("#evaluation-diagnoses-load-error"),
    diagnosesLoadErrorMessage: document.querySelector("#evaluation-diagnoses-load-error-message"),
    diagnosesLoadErrorCorrelation: document.querySelector("#evaluation-diagnoses-load-error-correlation"),
    diagnosesRetryButton: document.querySelector("#evaluation-diagnoses-retry-button"),
    diagnosesEmpty: document.querySelector("#evaluation-diagnoses-empty"),
    diagnosisAddButton: document.querySelector("#diagnosis-add-button"),
    diagnosisDialog: document.querySelector("#diagnosis-dialog"),
    diagnosisDialogPatientContext: document.querySelector("#diagnosis-dialog-patient-context"),
    diagnosisDialogCloseButton: document.querySelector("#diagnosis-dialog-close-button"),
    diagnosisDiscardConfirm: document.querySelector("#diagnosis-discard-confirm"),
    diagnosisDiscardStayButton: document.querySelector("#diagnosis-discard-stay-button"),
    diagnosisDiscardConfirmButton: document.querySelector("#diagnosis-discard-confirm-button"),
    diagnosisForm: document.querySelector("#diagnosis-form"),
    diagnosisFormTitle: document.querySelector("#diagnosis-form-title"),
    diagnosisIdInput: document.querySelector("#diagnosis-id"),
    diagnosisTypeSelect: document.querySelector("#diagnosis-type"),
    diagnosisCodeInput: document.querySelector("#diagnosis-code"),
    diagnosisDescriptionInput: document.querySelector("#diagnosis-description"),
    diagnosisDescriptionCounter: document.querySelector("#diagnosis-description-counter"),
    diagnosisNotesInput: document.querySelector("#diagnosis-notes"),
    diagnosisCancelButton: document.querySelector("#diagnosis-cancel-button"),
    diagnosisSaveButton: document.querySelector("#diagnosis-save-button"),
    diagnosisSaveLabel: document.querySelector("#diagnosis-save-label"),
    diagnosisSaveSpinner: document.querySelector("#diagnosis-save-spinner"),
    diagnosisNotice: document.querySelector("#diagnosis-notice"),
    diagnosisError: document.querySelector("#diagnosis-error"),
    diagnosisErrorMessage: document.querySelector("#diagnosis-error-message"),
    diagnosisErrorCorrelation: document.querySelector("#diagnosis-error-correlation"),
    diagnosisValidation: document.querySelector("#diagnosis-validation"),
    diagnosisValidationMessage: document.querySelector("#diagnosis-validation-message"),
    prescriptionsSection: document.querySelector("#evaluation-prescriptions-section"),
    prescriptionsCounter: document.querySelector("#evaluation-prescriptions-counter"),
    prescriptionAddButton: document.querySelector("#prescription-add-button"),
    prescriptionNotice: document.querySelector("#prescription-notice"),
    prescriptionDialog: document.querySelector("#prescription-dialog"),
    prescriptionDialogPatientContext: document.querySelector("#prescription-dialog-patient-context"),
    prescriptionDialogCloseButton: document.querySelector("#prescription-dialog-close-button"),
    prescriptionDiscardConfirm: document.querySelector("#prescription-discard-confirm"),
    prescriptionDiscardStayButton: document.querySelector("#prescription-discard-stay-button"),
    prescriptionDiscardConfirmButton: document.querySelector("#prescription-discard-confirm-button"),
    prescriptionError: document.querySelector("#prescription-error"),
    prescriptionErrorMessage: document.querySelector("#prescription-error-message"),
    prescriptionErrorCorrelation: document.querySelector("#prescription-error-correlation"),
    prescriptionValidation: document.querySelector("#prescription-validation"),
    prescriptionValidationMessage: document.querySelector("#prescription-validation-message"),
    prescriptionForm: document.querySelector("#prescription-form"),
    prescriptionItemsContainer: document.querySelector("#prescription-items-container"),
    prescriptionAddItemRowButton: document.querySelector("#prescription-add-item-row-button"),
    prescriptionGeneralInstructions: document.querySelector("#prescription-general-instructions"),
    prescriptionInstructionsCounter: document.querySelector("#prescription-instructions-counter"),
    prescriptionCancelButton: document.querySelector("#prescription-cancel-button"),
    prescriptionSubmitButton: document.querySelector("#prescription-submit-button"),
    prescriptionSubmitLabel: document.querySelector("#prescription-submit-label"),
    prescriptionSubmitSpinner: document.querySelector("#prescription-submit-spinner"),
    prescriptionsLoading: document.querySelector("#evaluation-prescriptions-loading"),
    prescriptionsLoadError: document.querySelector("#evaluation-prescriptions-load-error"),
    prescriptionsLoadErrorMessage: document.querySelector("#evaluation-prescriptions-load-error-message"),
    prescriptionsLoadErrorCorrelation: document.querySelector("#evaluation-prescriptions-load-error-correlation"),
    prescriptionsRetryButton: document.querySelector("#evaluation-prescriptions-retry-button"),
    prescriptionsEmpty: document.querySelector("#evaluation-prescriptions-empty"),
    prescriptionsList: document.querySelector("#evaluation-prescriptions-list"),
    addendumsSection: document.querySelector("#evaluation-addendums-section"),
    addendumsCounter: document.querySelector("#evaluation-addendums-counter"),
    addendumAddButton: document.querySelector("#addendum-add-button"),
    addendumNotice: document.querySelector("#addendum-notice"),
    addendumsEmpty: document.querySelector("#evaluation-addendums-empty"),
    addendumsList: document.querySelector("#evaluation-addendums-list"),
    addendumDialog: document.querySelector("#addendum-dialog"),
    addendumDialogCloseButton: document.querySelector("#addendum-dialog-close-button"),
    addendumDialogError: document.querySelector("#addendum-dialog-error"),
    addendumDialogErrorMessage: document.querySelector("#addendum-dialog-error-message"),
    addendumDialogErrorCorrelation: document.querySelector("#addendum-dialog-error-correlation"),
    addendumForm: document.querySelector("#addendum-form"),
    addendumReasonInput: document.querySelector("#addendum-reason-input"),
    addendumReasonError: document.querySelector("#addendum-reason-error"),
    addendumContentInput: document.querySelector("#addendum-content-input"),
    addendumContentCounter: document.querySelector("#addendum-content-counter"),
    addendumContentError: document.querySelector("#addendum-content-error"),
    addendumCancelButton: document.querySelector("#addendum-cancel-button"),
    addendumSubmitButton: document.querySelector("#addendum-submit-button"),
    addendumSubmitSpinner: document.querySelector("#addendum-submit-spinner")
  };
}
