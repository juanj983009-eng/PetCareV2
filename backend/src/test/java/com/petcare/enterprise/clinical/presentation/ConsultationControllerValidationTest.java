package com.petcare.enterprise.clinical.presentation;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.petcare.enterprise.clinical.application.ConsultationUseCase;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponseFactory;
import java.lang.reflect.Constructor;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.validation.beanvalidation.LocalValidatorFactoryBean;

class ConsultationControllerValidationTest {

    private ConsultationUseCase consultations;
    private MockMvc mvc;

    @BeforeEach
    void setUp() throws Exception {
        consultations = mock(ConsultationUseCase.class);
        ConsultationController controller = new ConsultationController(consultations);

        Class<?> handlerClass = Class.forName("com.petcare.enterprise.shared.infrastructure.web.error.ApiExceptionHandler");
        Constructor<?> ctor = handlerClass.getDeclaredConstructor(ApiErrorResponseFactory.class);
        ctor.setAccessible(true);
        Object exceptionHandler = ctor.newInstance(new ApiErrorResponseFactory(UUID::randomUUID));

        LocalValidatorFactoryBean validator = new LocalValidatorFactoryBean();
        validator.afterPropertiesSet();

        mvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(exceptionHandler)
                .setValidator(validator)
                .build();
    }

    @Test
    void saveEvaluationRejectsBlankReasonBeforeCallingUseCase() throws Exception {
        mvc.perform(put("/api/v1/consultations/{id}/evaluation", UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"   \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("reason"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("REQUIRED"));

        verifyNoInteractions(consultations);
    }

    @Test
    void addDiagnosisRejectsBlankDescriptionBeforeCallingUseCase() throws Exception {
        mvc.perform(post("/api/v1/consultations/{id}/diagnoses", UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"description\":\"   \",\"diagnosisType\":\"PRESUNTIVO\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("description"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("REQUIRED"));

        verifyNoInteractions(consultations);
    }

    @Test
    void updateDiagnosisRejectsOversizedDescriptionBeforeCallingUseCase() throws Exception {
        mvc.perform(put("/api/v1/consultations/{id}/diagnoses/{diagId}", UUID.randomUUID(), UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"description\":\"%s\",\"diagnosisType\":\"DEFINITIVO\"}".formatted("A".repeat(301))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("description"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("INVALID_SIZE"));

        verifyNoInteractions(consultations);
    }

    @Test
    void issuePrescriptionRejectsEmptyItemsAndBlankItemFieldsBeforeCallingUseCase() throws Exception {
        mvc.perform(post("/api/v1/consultations/{id}/prescriptions", UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("items"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("REQUIRED"));

        mvc.perform(post("/api/v1/consultations/{id}/prescriptions", UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"medicationName\":\"\",\"dosage\":\"10mg\",\"frequency\":\"12h\",\"duration\":\"5d\"}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("items[0].medicationName"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("REQUIRED"));

        verifyNoInteractions(consultations);
    }
}
