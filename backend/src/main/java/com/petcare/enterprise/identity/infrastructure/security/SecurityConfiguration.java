package com.petcare.enterprise.identity.infrastructure.security;

import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorCode;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponseFactory;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponseWriter;
import com.petcare.enterprise.tenancy.application.TenantContext;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.AuthenticationEntryPoint;

@Configuration
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class SecurityConfiguration {

    @Bean
    SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            ApiErrorResponseFactory errorFactory,
            ApiErrorResponseWriter errorWriter,
            TenantContext tenantContext) throws Exception {
        return http
                .csrf(csrf -> csrf.disable())
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(authorize -> authorize
                        .requestMatchers("/actuator/health").permitAll()
                        .requestMatchers(HttpMethod.GET, "/presentacion", "/presentacion/", "/presentacion-assets/**").permitAll()
                        .requestMatchers("/api/v1/auth/login", "/api/v1/auth/login/verify-2fa").permitAll()
                        .requestMatchers("/api/v1/platform/tenants").hasAuthority("PLATFORM_TENANT_CREATE")
                        .requestMatchers(HttpMethod.GET, "/api/v1/owners", "/api/v1/owners/**")
                            .hasAuthority("OWNER_READ")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/owners/*")
                            .hasAuthority("OWNER_UPDATE")
                        .requestMatchers("/api/v1/owners", "/api/v1/owners/**")
                            .hasAuthority("OWNER_CREATE")
                        .requestMatchers(HttpMethod.GET, "/api/v1/patients/*/vaccinations", "/api/v1/patients/*/vaccinations/**")
                            .hasAuthority("VACCINATION_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/vaccinations")
                            .hasAuthority("VACCINATION_CREATE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/vaccinations/*/corrections")
                            .hasAuthority("VACCINATION_UPDATE")
                        .requestMatchers(HttpMethod.GET, "/api/v1/patients/*/dewormings", "/api/v1/patients/*/dewormings/**")
                            .hasAuthority("DEWORMING_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/dewormings")
                            .hasAuthority("DEWORMING_CREATE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/dewormings/*/corrections")
                            .hasAuthority("DEWORMING_UPDATE")
                        .requestMatchers(HttpMethod.GET, "/api/v1/patients/*/procedures", "/api/v1/patients/*/procedures/**")
                            .hasAuthority("PROCEDURE_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/procedures")
                            .hasAuthority("PROCEDURE_CREATE")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/patients/*/procedures/*")
                            .hasAuthority("PROCEDURE_UPDATE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/procedures/*/start")
                            .hasAuthority("PROCEDURE_EXECUTE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/procedures/*/complete")
                            .hasAuthority("PROCEDURE_COMPLETE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/procedures/*/cancel")
                            .hasAuthority("PROCEDURE_UPDATE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/procedures/*/follow-ups")
                            .hasAuthority("PROCEDURE_FOLLOW_UP")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/procedures/*/corrections")
                            .hasAuthority("PROCEDURE_CORRECT")
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/patients/*/treatments",
                                "/api/v1/patients/*/treatments/**",
                                "/api/v1/treatments/upcoming-controls")
                            .hasAuthority("TREATMENT_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/treatments")
                            .hasAuthority("TREATMENT_CREATE")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/patients/*/treatments/*")
                            .hasAuthority("TREATMENT_UPDATE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/treatments/*/prescriptions")
                            .hasAuthority("TREATMENT_UPDATE")
                        .requestMatchers(HttpMethod.POST,
                                "/api/v1/patients/*/treatments/*/start",
                                "/api/v1/patients/*/treatments/*/suspend",
                                "/api/v1/patients/*/treatments/*/complete",
                                "/api/v1/patients/*/treatments/*/cancel")
                            .hasAuthority("TREATMENT_STATUS_MANAGE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/treatments/*/follow-ups")
                            .hasAuthority("TREATMENT_FOLLOW_UP")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/treatments/*/corrections")
                            .hasAuthority("TREATMENT_CORRECT")
                        .requestMatchers(HttpMethod.GET, "/api/v1/patients/*/notes")
                            .hasAuthority("CLINICAL_NOTE_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/notes")
                            .hasAuthority("CLINICAL_NOTE_CREATE")
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/patients/*/documents",
                                "/api/v1/patients/*/documents/*/download")
                            .hasAuthority("CLINICAL_DOCUMENT_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/documents")
                            .hasAuthority("CLINICAL_DOCUMENT_UPLOAD")
                        .requestMatchers(HttpMethod.GET, "/api/v1/patients/*/allergies", "/api/v1/patients/*/allergies/*")
                            .hasAnyAuthority("PATIENT_READ", "CONSULTATION_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/allergies")
                            .hasAuthority("CONSULTATION_UPDATE")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/patients/*/allergies/*")
                            .hasAuthority("CONSULTATION_UPDATE")
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/patients/*/allergies/*/status")
                            .hasAuthority("CONSULTATION_UPDATE")
                        .requestMatchers(HttpMethod.GET, "/api/v1/patients/*/consultations", "/api/v1/patients/*/diagnoses")
                            .hasAuthority("CONSULTATION_READ")
                        .requestMatchers(HttpMethod.GET, "/api/v1/patients", "/api/v1/patients/**")
                            .hasAuthority("PATIENT_READ")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/patients/*")
                            .hasAuthority("PATIENT_UPDATE")
                        .requestMatchers("/api/v1/patients", "/api/v1/patients/**")
                            .hasAuthority("PATIENT_CREATE")
                        .requestMatchers(HttpMethod.GET, "/api/v1/appointments/options")
                            .hasAnyAuthority("APPOINTMENT_READ", "APPOINTMENT_CREATE", "APPOINTMENT_RESCHEDULE")
                        .requestMatchers(HttpMethod.GET, "/api/v1/appointments/*/consultation")
                            .hasAuthority("CONSULTATION_READ")
                        .requestMatchers(HttpMethod.GET, "/api/v1/appointments", "/api/v1/appointments/**")
                            .hasAuthority("APPOINTMENT_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/appointments")
                            .hasAuthority("APPOINTMENT_CREATE")
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/appointments/*/status")
                            .hasAuthority("APPOINTMENT_STATUS_UPDATE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/appointments/*/arrival-correction")
                            .hasAuthority("APPOINTMENT_STATUS_UPDATE")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/appointments/*/schedule")
                            .hasAuthority("APPOINTMENT_RESCHEDULE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/appointments/*/no-show-reschedule")
                            .hasAuthority("APPOINTMENT_RESCHEDULE")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/appointments/*/cancellation")
                            .hasAuthority("APPOINTMENT_CANCEL")
                        .requestMatchers(HttpMethod.POST, "/api/v1/appointments/*/consultation")
                            .hasAuthority("CONSULTATION_CREATE")
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/consultations/*",
                                "/api/v1/consultations/*/diagnoses",
                                "/api/v1/consultations/*/prescriptions",
                                "/api/v1/consultations/*/addendums",
                                "/api/v1/consultations/*/addendums/*")
                            .hasAuthority("CONSULTATION_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/consultations/*/addendums")
                            .hasAuthority("CLINICAL_ADDENDUM_CREATE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/consultations/*/finalize")
                            .hasAuthority("CONSULTATION_FINALIZE")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/consultations/*/evaluation")
                            .hasAuthority("CONSULTATION_UPDATE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/consultations/*/diagnoses", "/api/v1/consultations/*/prescriptions")
                            .hasAuthority("CONSULTATION_UPDATE")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/consultations/*/diagnoses/*")
                            .hasAuthority("CONSULTATION_UPDATE")
                        .requestMatchers("/api/v1/appointments", "/api/v1/appointments/**")
                            .hasAuthority("APPOINTMENT_CREATE")
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/roles", "/api/v1/roles/**")
                            .hasAuthority("ROLE_READ")
                        .requestMatchers("/api/v1/roles", "/api/v1/roles/**")
                            .hasAuthority("ROLE_MANAGE")
                        .requestMatchers("/api/v1/users/*/roles").hasAuthority("ROLE_MANAGE")
                        .requestMatchers(HttpMethod.GET, "/api/v1/users", "/api/v1/users/**")
                            .hasAuthority("USER_READ")
                        .requestMatchers("/api/v1/users", "/api/v1/users/**")
                            .hasAuthority("USER_MANAGE")
                        .requestMatchers(HttpMethod.GET, "/api/v1/products", "/api/v1/products/**")
                            .hasAuthority("PRODUCT_READ")
                        .requestMatchers(HttpMethod.POST, "/api/v1/products")
                            .hasAuthority("PRODUCT_CREATE")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/products/*")
                            .hasAuthority("PRODUCT_UPDATE")
                        .requestMatchers(HttpMethod.POST, "/api/v1/inventory/entries", "/api/v1/inventory/entries/**")
                            .hasAuthority("INVENTORY_ENTRY")
                        .requestMatchers(HttpMethod.POST, "/api/v1/inventory/adjustments", "/api/v1/inventory/adjustments/**")
                            .hasAuthority("INVENTORY_ENTRY")
                        .requestMatchers(HttpMethod.POST, "/api/v1/inventory/physical-counts", "/api/v1/inventory/physical-counts/**")
                            .hasAuthority("INVENTORY_ENTRY")
                        .requestMatchers(HttpMethod.GET, "/api/v1/patients/*/preventive-summary")
                    .hasAnyAuthority("PATIENT_READ", "NOTIFICATION_READ")
                .requestMatchers(HttpMethod.GET, "/api/v1/notifications/internal")
                    .hasAuthority("NOTIFICATION_READ")
                .requestMatchers(HttpMethod.POST, "/api/v1/notifications/internal/**")
                    .hasAuthority("NOTIFICATION_MANAGE")
                .requestMatchers(HttpMethod.GET, "/api/v1/inventory", "/api/v1/inventory/**")
                            .hasAuthority("INVENTORY_READ")
                        .anyRequest().authenticated())
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(authenticationEntryPoint(errorFactory, errorWriter))
                        .accessDeniedHandler((request, response, exception) -> errorWriter.write(
                                response,
                                HttpStatus.FORBIDDEN,
                                errorFactory.create(
                                        ApiErrorCode.ACCESS_DENIED,
                                        "No tienes permiso para realizar esta operación."))))
                .oauth2ResourceServer(oauth2 -> oauth2
                        .authenticationEntryPoint(authenticationEntryPoint(errorFactory, errorWriter))
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(new PetCareJwtAuthenticationConverter())))
                .addFilterBefore(new TenantMdcFilter(tenantContext), AuthorizationFilter.class)
                .httpBasic(httpBasic -> httpBasic.disable())
                .formLogin(formLogin -> formLogin.disable())
                .logout(logout -> logout.disable())
                .build();
    }

    private static AuthenticationEntryPoint authenticationEntryPoint(
            ApiErrorResponseFactory errorFactory,
            ApiErrorResponseWriter errorWriter) {
        return (request, response, exception) -> errorWriter.write(
                response,
                HttpStatus.UNAUTHORIZED,
                errorFactory.create(
                        ApiErrorCode.UNAUTHORIZED,
                        "Debes autenticarte para continuar."));
    }

}
