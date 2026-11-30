package com.petcare.enterprise.identity.presentation;

import com.petcare.enterprise.audit.application.CorrelationIdProvider;
import com.petcare.enterprise.identity.application.AuthenticatedSessionProvider;
import com.petcare.enterprise.identity.application.LoginCommand;
import com.petcare.enterprise.identity.application.LoginUseCase;
import com.petcare.enterprise.identity.application.SelfAccountUseCase;
import com.petcare.enterprise.identity.application.SelfAccountUseCase.ChangeOwnPasswordCommand;
import com.petcare.enterprise.identity.application.SelfAccountUseCase.LoadedAccountImage;
import com.petcare.enterprise.identity.application.SelfAccountUseCase.UpdateOwnProfileCommand;
import com.petcare.enterprise.identity.application.SelfAccountUseCase.UploadAccountImageCommand;
import com.petcare.enterprise.identity.application.TwoFactorUseCase;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/auth")
class AuthController {

    private final LoginUseCase loginUseCase;
    private final CorrelationIdProvider correlationIdProvider;
    private final AuthenticatedSessionProvider sessionProvider;
    private final SelfAccountUseCase selfAccountUseCase;
    private final TwoFactorUseCase twoFactorUseCase;

    AuthController(
            LoginUseCase loginUseCase,
            CorrelationIdProvider correlationIdProvider,
            AuthenticatedSessionProvider sessionProvider,
            SelfAccountUseCase selfAccountUseCase,
            TwoFactorUseCase twoFactorUseCase) {
        this.loginUseCase = loginUseCase;
        this.correlationIdProvider = correlationIdProvider;
        this.sessionProvider = sessionProvider;
        this.selfAccountUseCase = selfAccountUseCase;
        this.twoFactorUseCase = twoFactorUseCase;
    }

    @PostMapping("/login")
    ResponseEntity<LoginResponse> login(@Valid @RequestBody LoginRequest request) {
        return ResponseEntity.ok(LoginResponse.from(loginUseCase.login(new LoginCommand(
                request.clinicSlug(),
                request.email(),
                request.password(),
                correlationIdProvider.currentCorrelationId()))));
    }

    @PostMapping("/login/verify-2fa")
    ResponseEntity<LoginResponse> verifyTwoFactor(@Valid @RequestBody VerifyTwoFactorLoginRequest request) {
        return ResponseEntity.ok(LoginResponse.from(twoFactorUseCase.verifyLoginChallenge(
                request.challengeToken(),
                request.code())));
    }

    @GetMapping("/session")
    SessionResponse session() {
        return SessionResponse.from(sessionProvider.requireSession());
    }

    @PutMapping("/profile")
    ResponseEntity<SessionResponse> updateOwnProfile(@Valid @RequestBody UpdateOwnProfileRequest request) {
        return ResponseEntity.ok(SessionResponse.from(selfAccountUseCase.updateOwnProfile(
                new UpdateOwnProfileCommand(request.firstName(), request.lastName()))));
    }

    @PutMapping("/profile/cover")
    ResponseEntity<SessionResponse> updateOwnCover(@Valid @RequestBody UpdateOwnCoverRequest request) {
        return ResponseEntity.ok(SessionResponse.from(selfAccountUseCase.updateOwnCoverPreset(request.coverPreset())));
    }

    @PutMapping(value = "/profile/avatar", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<SessionResponse> uploadOwnAvatar(@RequestParam("file") MultipartFile file) {
        return ResponseEntity.ok(SessionResponse.from(
                selfAccountUseCase.uploadOwnAvatar(toUploadCommand(file))));
    }

    @GetMapping("/profile/avatar")
    ResponseEntity<byte[]> loadOwnAvatar() {
        return imageResponse(selfAccountUseCase.loadOwnAvatar());
    }

    @DeleteMapping("/profile/avatar")
    ResponseEntity<SessionResponse> removeOwnAvatar() {
        return ResponseEntity.ok(SessionResponse.from(selfAccountUseCase.removeOwnAvatar()));
    }

    @PutMapping(value = "/profile/cover/image", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<SessionResponse> uploadOwnCoverImage(@RequestParam("file") MultipartFile file) {
        return ResponseEntity.ok(SessionResponse.from(
                selfAccountUseCase.uploadOwnCoverImage(toUploadCommand(file))));
    }

    @GetMapping("/profile/cover/image")
    ResponseEntity<byte[]> loadOwnCoverImage() {
        return imageResponse(selfAccountUseCase.loadOwnCoverImage());
    }

    @DeleteMapping("/profile/cover")
    ResponseEntity<SessionResponse> removeOwnCover() {
        return ResponseEntity.ok(SessionResponse.from(selfAccountUseCase.removeOwnCover()));
    }

    private static UploadAccountImageCommand toUploadCommand(MultipartFile file) {
        if (file == null) {
            return new UploadAccountImageCommand(null, null, null);
        }
        try {
            return new UploadAccountImageCommand(file.getOriginalFilename(), file.getContentType(), file.getBytes());
        } catch (IOException ex) {
            throw new UncheckedIOException("No se pudo leer la imagen enviada.", ex);
        }
    }

    private static ResponseEntity<byte[]> imageResponse(LoadedAccountImage image) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(image.contentType()));
        headers.set("X-Content-Type-Options", "nosniff");
        headers.setCacheControl("no-store");
        headers.setContentLength(image.content().length);
        return ResponseEntity.ok().headers(headers).body(image.content());
    }

    @PostMapping("/change-password")
    ResponseEntity<Void> changeOwnPassword(@Valid @RequestBody ChangeOwnPasswordRequest request) {
        selfAccountUseCase.changeOwnPassword(new ChangeOwnPasswordCommand(
                request.currentPassword(),
                request.newPassword(),
                request.confirmPassword()));
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/security-activity")
    List<SecurityActivityResponse> securityActivity() {
        return selfAccountUseCase.listOwnSecurityActivity().stream()
                .map(event -> new SecurityActivityResponse(
                        event.eventType(),
                        activityLabel(event.eventType()),
                        event.occurredAt()))
                .toList();
    }

    private static String activityLabel(String eventType) {
        return switch (eventType) {
            case "LOGIN_SUCCESS" -> "Inicio de sesión exitoso";
            case "OWN_PROFILE_UPDATED" -> "Perfil actualizado";
            case "OWN_PASSWORD_CHANGED" -> "Contraseña actualizada";
            case "TWO_FACTOR_ENABLED" -> "Verificación en dos pasos activada";
            case "TWO_FACTOR_DISABLED" -> "Verificación en dos pasos desactivada";
            default -> eventType;
        };
    }

    @GetMapping("/2fa/status")
    TwoFactorUseCase.TwoFactorStatus twoFactorStatus() {
        return twoFactorUseCase.status();
    }

    @PostMapping("/2fa/setup")
    TwoFactorUseCase.TwoFactorSetupResult beginTwoFactorSetup(@Valid @RequestBody TwoFactorPasswordRequest request) {
        return twoFactorUseCase.beginSetup(request.currentPassword());
    }

    @PostMapping("/2fa/confirm")
    TwoFactorConfirmResponse confirmTwoFactorSetup(@Valid @RequestBody TwoFactorCodeRequest request) {
        return new TwoFactorConfirmResponse(twoFactorUseCase.confirmSetup(request.code()));
    }

    @PostMapping("/2fa/disable")
    ResponseEntity<Void> disableTwoFactor(@Valid @RequestBody TwoFactorPasswordRequest request) {
        twoFactorUseCase.disable(request.currentPassword());
        return ResponseEntity.noContent().build();
    }

    record SecurityActivityResponse(String eventType, String label, Instant occurredAt) {
    }

    record VerifyTwoFactorLoginRequest(@NotBlank String challengeToken, @NotBlank String code) {
    }

    record TwoFactorPasswordRequest(@NotBlank(message = "Ingresa tu contraseña actual.") String currentPassword) {
    }

    record TwoFactorCodeRequest(@NotBlank(message = "Ingresa el código de verificación.") String code) {
    }

    record TwoFactorConfirmResponse(List<String> recoveryCodes) {
    }

    record UpdateOwnCoverRequest(@NotBlank String coverPreset) {
    }
}
