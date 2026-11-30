package com.petcare.enterprise.clinical.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class TreatmentDomainTest {

    @Test
    void resolvesInitialStatusByOriginAndRejectsInvalidCombinations() {
        assertThat(TreatmentLifecycleRules.resolveInitialStatus(ClinicalOriginType.CONSULTA_CLINICA, null))
                .isEqualTo(TreatmentStatus.ACTIVO);
        assertThat(TreatmentLifecycleRules.resolveInitialStatus(ClinicalOriginType.DIRECTA_CLINICA, "PLANIFICADO"))
                .isEqualTo(TreatmentStatus.PLANIFICADO);
        assertThat(TreatmentLifecycleRules.resolveInitialStatus(ClinicalOriginType.HISTORICO_EXTERNO, null))
                .isEqualTo(TreatmentStatus.FINALIZADO);

        assertThatThrownBy(() -> TreatmentLifecycleRules.resolveInitialStatus(
                ClinicalOriginType.CONSULTA_CLINICA, "FINALIZADO"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> TreatmentLifecycleRules.resolveInitialStatus(
                ClinicalOriginType.HISTORICO_EXTERNO, "PLANIFICADO"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void enforcesValidAndInvalidLifecycleTransitionsAndMandatoryReasons() {
        assertThat(TreatmentStatus.PLANIFICADO.canTransitionTo(TreatmentStatus.ACTIVO)).isTrue();
        assertThat(TreatmentStatus.PLANIFICADO.canTransitionTo(TreatmentStatus.CANCELADO)).isTrue();
        assertThat(TreatmentStatus.PLANIFICADO.canTransitionTo(TreatmentStatus.FINALIZADO)).isFalse();
        assertThat(TreatmentStatus.ACTIVO.canTransitionTo(TreatmentStatus.SUSPENDIDO)).isTrue();
        assertThat(TreatmentStatus.ACTIVO.canTransitionTo(TreatmentStatus.FINALIZADO)).isTrue();
        assertThat(TreatmentStatus.SUSPENDIDO.canTransitionTo(TreatmentStatus.ACTIVO)).isTrue();
        assertThat(TreatmentStatus.FINALIZADO.isTerminal()).isTrue();
        assertThat(TreatmentStatus.CANCELADO.isTerminal()).isTrue();

        assertThatThrownBy(() -> TreatmentLifecycleRules.validateTransition(
                TreatmentStatus.ACTIVO, TreatmentStatus.SUSPENDIDO, null, null, "  "))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("suspensión");

        assertThatThrownBy(() -> TreatmentLifecycleRules.validateTransition(
                TreatmentStatus.PLANIFICADO, TreatmentStatus.CANCELADO, null, null, null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("cancelación");

        LocalDate expected = LocalDate.of(2026, 12, 10);
        LocalDate early = LocalDate.of(2026, 12, 5);
        assertThatThrownBy(() -> TreatmentLifecycleRules.validateTransition(
                TreatmentStatus.ACTIVO, TreatmentStatus.FINALIZADO, expected, early, null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("anticipadamente");

        // On-time finalization does not require reason
        TreatmentLifecycleRules.validateTransition(
                TreatmentStatus.ACTIVO, TreatmentStatus.FINALIZADO, expected, expected, null);

        // Terminal states cannot transition
        assertThatThrownBy(() -> TreatmentLifecycleRules.validateTransition(
                TreatmentStatus.FINALIZADO, TreatmentStatus.ACTIVO, null, null, "Reabrir"))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> TreatmentLifecycleRules.validateTransition(
                TreatmentStatus.CANCELADO, TreatmentStatus.ACTIVO, null, null, "Reabrir"))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void validatesDateOrderingAndFollowUpEnums() {
        LocalDate start = LocalDate.of(2026, 11, 20);
        assertThatThrownBy(() -> TreatmentLifecycleRules.validateDates(
                start, start.minusDays(1), null, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> TreatmentLifecycleRules.validateDates(
                start, null, start.minusDays(1), null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> TreatmentLifecycleRules.validateDates(
                start, null, null, start.minusDays(1)))
                .isInstanceOf(IllegalArgumentException.class);

        assertThat(TreatmentEvolutionStatus.fromRaw("mejoria")).isEqualTo(TreatmentEvolutionStatus.MEJORIA);
        assertThat(TreatmentComplianceLevel.fromRaw(null)).isEqualTo(TreatmentComplianceLevel.NO_REPORTADO);
        assertThat(TreatmentComplianceLevel.fromRaw("parcial")).isEqualTo(TreatmentComplianceLevel.PARCIAL);
    }
}
