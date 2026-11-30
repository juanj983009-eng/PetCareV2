package com.petcare.enterprise.identity.application;

public final class TwoFactorLockedException extends RuntimeException {

    public TwoFactorLockedException() {
        super("Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.");
    }
}
