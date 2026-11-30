package com.petcare.enterprise.clinical.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.petcare.enterprise.clinical.domain.ClinicalDocumentValidator.InvalidDocumentException;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class ClinicalDocumentValidatorTest {

    @Test
    void acceptsValidPdfPngJpegAndWebpAndComputesSha256() {
        byte[] pdf = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n".getBytes(StandardCharsets.UTF_8);
        var pdfRes = ClinicalDocumentValidator.validate("lab_report.pdf", "application/pdf", pdf, 1024 * 1024);
        assertThat(pdfRes.contentType()).isEqualTo("application/pdf");
        assertThat(pdfRes.extension()).isEqualTo("pdf");
        assertThat(pdfRes.sanitizedFilename()).isEqualTo("lab_report.pdf");
        assertThat(pdfRes.sha256Checksum()).hasSize(64);

        byte[] png = new byte[] { (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00 };
        var pngRes = ClinicalDocumentValidator.validate("rx.png", "image/png", png, 1024);
        assertThat(pngRes.contentType()).isEqualTo("image/png");

        byte[] jpg = new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0 };
        var jpgRes = ClinicalDocumentValidator.validate("foto.jpeg", "image/jpeg", jpg, 1024);
        assertThat(jpgRes.contentType()).isEqualTo("image/jpeg");

        byte[] webp = new byte[] { 'R', 'I', 'F', 'F', 0x00, 0x00, 0x00, 0x00, 'W', 'E', 'B', 'P' };
        var webpRes = ClinicalDocumentValidator.validate("eco.webp", "image/webp", webp, 1024);
        assertThat(webpRes.contentType()).isEqualTo("image/webp");
    }

    @Test
    void rejectsSvgHtmlExecutablesSpoofedExtensionsAndPathTraversal() {
        byte[] svg = "<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>".getBytes(StandardCharsets.UTF_8);
        assertThatThrownBy(() -> ClinicalDocumentValidator.validate("img.svg", "image/svg+xml", svg, 1024))
                .isInstanceOf(InvalidDocumentException.class)
                .hasMessageContaining("SVG");

        byte[] html = "<!DOCTYPE html><html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8);
        assertThatThrownBy(() -> ClinicalDocumentValidator.validate("fake.pdf", "application/pdf", html, 1024))
                .isInstanceOf(InvalidDocumentException.class)
                .hasMessageContaining("HTML");

        byte[] exe = new byte[] { 'M', 'Z', (byte) 0x90, 0x00, 0x03 };
        assertThatThrownBy(() -> ClinicalDocumentValidator.validate("payload.pdf", "application/pdf", exe, 1024))
                .isInstanceOf(InvalidDocumentException.class)
                .hasMessageContaining("ejecutables");

        byte[] pdf = "%PDF-1.4\n...".getBytes(StandardCharsets.UTF_8);
        assertThatThrownBy(() -> ClinicalDocumentValidator.validate("../../etc/passwd", "application/pdf", pdf, 1024))
                .isInstanceOf(InvalidDocumentException.class)
                .hasMessageContaining("rutas");

        assertThatThrownBy(() -> ClinicalDocumentValidator.validate("wrong.png", "image/png", pdf, 1024))
                .isInstanceOf(InvalidDocumentException.class)
                .hasMessageContaining("extensión");

        assertThatThrownBy(() -> ClinicalDocumentValidator.validate("huge.pdf", "application/pdf", pdf, 5))
                .isInstanceOf(InvalidDocumentException.class)
                .hasMessageContaining("tamaño máximo");
    }
}
