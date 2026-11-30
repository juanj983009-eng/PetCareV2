package com.petcare.enterprise.identity.application;

import com.petcare.enterprise.identity.application.AuthenticatedSessionProvider.AuthenticatedSession;
import com.petcare.enterprise.identity.application.IdentityRepository.SecurityActivityEvent;
import java.util.List;

public interface SelfAccountUseCase {

    AuthenticatedSession updateOwnProfile(UpdateOwnProfileCommand command);

    AuthenticatedSession updateOwnCoverPreset(String coverPreset);

    AuthenticatedSession uploadOwnAvatar(UploadAccountImageCommand command);

    AuthenticatedSession removeOwnAvatar();

    LoadedAccountImage loadOwnAvatar();

    AuthenticatedSession uploadOwnCoverImage(UploadAccountImageCommand command);

    AuthenticatedSession removeOwnCover();

    LoadedAccountImage loadOwnCoverImage();

    void changeOwnPassword(ChangeOwnPasswordCommand command);

    List<SecurityActivityEvent> listOwnSecurityActivity();

    record UpdateOwnProfileCommand(String firstName, String lastName) {
    }

    record UploadAccountImageCommand(String originalFilename, String contentType, byte[] content) {
    }

    record LoadedAccountImage(String contentType, byte[] content) {
    }

    record ChangeOwnPasswordCommand(String currentPassword, String newPassword, String confirmPassword) {
    }
}
