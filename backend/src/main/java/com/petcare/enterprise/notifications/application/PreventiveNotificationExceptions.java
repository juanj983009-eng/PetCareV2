package com.petcare.enterprise.notifications.application;

public final class PreventiveNotificationExceptions {

    private PreventiveNotificationExceptions() {
    }

    public static class NotificationNotFoundException extends RuntimeException {
        public NotificationNotFoundException(String message) {
            super(message);
        }
    }

    public static class NotificationBranchForbiddenException extends RuntimeException {
        public NotificationBranchForbiddenException() {
            super("No tienes acceso autorizado a la sucursal solicitada.");
        }
    }

    public static class OwnerNotificationsNotAcceptedException extends RuntimeException {
        public OwnerNotificationsNotAcceptedException() {
            super("El propietario no ha autorizado recibir notificaciones externas.");
        }
    }

    public static class InvalidNotificationQueryException extends RuntimeException {
        public InvalidNotificationQueryException(String message) {
            super(message);
        }
    }
}
