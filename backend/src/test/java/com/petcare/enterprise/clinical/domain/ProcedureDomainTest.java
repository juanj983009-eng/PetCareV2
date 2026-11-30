package com.petcare.enterprise.clinical.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class ProcedureDomainTest {

    @Test
    void procedureTypeDistinguishesSurgicalAndSimpleProcedures() {
        assertThat(ProcedureType.fromRaw("cirugia")).isEqualTo(ProcedureType.CIRUGIA);
        assertThat(ProcedureType.CIRUGIA.isSurgical()).isTrue();
        assertThat(ProcedureType.ESTERILIZACION.isSurgical()).isTrue();

        assertThat(ProcedureType.CURACION.isSurgical()).isFalse();
        assertThat(ProcedureType.ODONTOLOGIA.isSurgical()).isFalse();
        assertThat(ProcedureType.PROCEDIMIENTO_DIAGNOSTICO.isSurgical()).isFalse();
        assertThat(ProcedureType.SUTURA.isSurgical()).isFalse();
        assertThat(ProcedureType.OTRO.isSurgical()).isFalse();

        assertThatThrownBy(() -> ProcedureType.fromRaw("DESCONOCIDO"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ProcedureType.fromRaw(" "))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void procedureStatusEnforcesLifecycleTransitions() {
        assertThat(ProcedureStatus.PROGRAMADO.canTransitionTo(ProcedureStatus.EN_EJECUCION)).isTrue();
        assertThat(ProcedureStatus.PROGRAMADO.canTransitionTo(ProcedureStatus.REALIZADO)).isTrue();
        assertThat(ProcedureStatus.PROGRAMADO.canTransitionTo(ProcedureStatus.CANCELADO)).isTrue();
        assertThat(ProcedureStatus.PROGRAMADO.canTransitionTo(ProcedureStatus.PROGRAMADO)).isFalse();

        assertThat(ProcedureStatus.EN_EJECUCION.canTransitionTo(ProcedureStatus.REALIZADO)).isTrue();
        assertThat(ProcedureStatus.EN_EJECUCION.canTransitionTo(ProcedureStatus.CANCELADO)).isTrue();
        assertThat(ProcedureStatus.EN_EJECUCION.canTransitionTo(ProcedureStatus.PROGRAMADO)).isFalse();

        assertThat(ProcedureStatus.REALIZADO.canTransitionTo(ProcedureStatus.CANCELADO)).isFalse();
        assertThat(ProcedureStatus.REALIZADO.canTransitionTo(ProcedureStatus.EN_EJECUCION)).isFalse();
        assertThat(ProcedureStatus.CANCELADO.canTransitionTo(ProcedureStatus.REALIZADO)).isFalse();
        assertThat(ProcedureStatus.CANCELADO.canTransitionTo(ProcedureStatus.EN_EJECUCION)).isFalse();
    }

    @Test
    void procedureFollowUpStatusDefaultsToSinSeguimientoAndParsesValidValues() {
        assertThat(ProcedureFollowUpStatus.fromRaw(null)).isEqualTo(ProcedureFollowUpStatus.SIN_SEGUIMIENTO);
        assertThat(ProcedureFollowUpStatus.fromRaw("  ")).isEqualTo(ProcedureFollowUpStatus.SIN_SEGUIMIENTO);
        assertThat(ProcedureFollowUpStatus.fromRaw("en_seguimiento")).isEqualTo(ProcedureFollowUpStatus.EN_SEGUIMIENTO);
        assertThat(ProcedureFollowUpStatus.fromRaw("OBSERVACION_REQUERIDA")).isEqualTo(ProcedureFollowUpStatus.OBSERVACION_REQUERIDA);
        assertThat(ProcedureFollowUpStatus.fromRaw("ALTA_CLINICA")).isEqualTo(ProcedureFollowUpStatus.ALTA_CLINICA);
        assertThatThrownBy(() -> ProcedureFollowUpStatus.fromRaw("INVALIDO"))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
