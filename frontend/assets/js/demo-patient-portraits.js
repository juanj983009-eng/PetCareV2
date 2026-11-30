// Generated portraits belong only to these explicitly created fictional demo records.
// They are illustrative, sometimes shared portraits, not patient uploads.
// Associations are explicit IDs; never select an image by name or species.
const portraits = Object.freeze({
  "e57a2610-0000-4000-8000-000000000001": "presentation-patient-1.jpg",
  "e57a2610-0000-4000-8000-000000000002": "presentation-patient-2.jpg",
  "e57a2610-0000-4000-8000-000000000003": "presentation-patient-3.jpg",
  "e57a2610-0000-4000-8000-000000000004": "presentation-patient-4.jpg",
  "e57a2610-0000-4000-8000-000000000005": "presentation-patient-5.jpg",
  "e57a2610-0000-4000-8000-000000000006": "presentation-patient-6.jpg",
  "e57a2610-0000-4000-8000-000000000007": "presentation-patient-7.jpg",
  "e57a2610-0000-4000-8000-000000000008": "presentation-patient-8.jpg",
  "e57a2610-0000-4000-8000-000000000009": "presentation-patient-9.jpg",
  "e57a2610-0000-4000-8000-000000000010": "presentation-patient-10.jpg",
  "e57a2610-0000-4000-8000-000000000011": "presentation-patient-11.jpg",
  "e57a2610-0000-4000-8000-000000000012": "presentation-patient-12.jpg",
  "e57a2610-0000-4000-8000-000000000013": "presentation-patient-13.jpg",
  "e57a2610-0000-4000-8000-000000000014": "presentation-patient-14.jpg",
  "e57a2610-0000-4000-8000-000000000015": "presentation-patient-15.jpg",
  "e57a2610-0000-4000-8000-000000000016": "presentation-patient-16.jpg",
  // Caninos existentes
  "e949393f-77aa-4e49-8d27-bddcbd4e0fbc": "demo-luna.webp",
  "5aa9b2c7-ae6e-471f-9b44-21fd8e4a380f": "demo-max.webp",
  "a32cf10b-60c6-48d7-a7d5-83d0cdd0624f": "demo-toby.webp",
  "f93bf76c-1eb9-4ac4-a32a-1dcc1384d293": "demo-bruno.jpg",
  "08b07d07-f7a2-49b9-961e-81ecfc8ee5a4": "demo-rocky.jpg",
  "83401d16-5a48-42ad-9fb5-591de2e5efd2": "demo-max.webp",
  "d7591310-30e6-4d67-a94b-63b7b39ffbca": "demo-toby.webp",
  "707a03d7-66d8-4ca8-9482-95d34ae8207c": "demo-luna.webp",
  "74fac533-8eaa-4c62-b269-ef2d8374b613": "demo-rocky.jpg",
  "8a9bb094-d819-4d50-99af-ba0db482ad36": "demo-toby.webp",
  "d8a93ba3-a9ff-4ac6-87d5-f88dcc88b450": "demo-bruno.jpg",
  "34fd524c-2235-41bf-b4b3-738fc7908b8c": "demo-luna.webp", // Luna DEMO
  // Felinos existentes
  "cd64330b-f988-4967-ab06-ef93bb4546a7": "demo-simba.jpg",
  "a91fd4cb-4d19-4b8e-a413-d3c16ad30778": "demo-mila.webp",
  "2c3c8019-b9b7-4ef7-b2f8-36726d7b62ce": "demo-mila.webp",
  "dde2565f-6977-4535-b5fe-cc67044a8d43": "demo-kira.jpg",
  "c3d72f2f-6f8f-40c9-ae36-9958c48b147a": "demo-kira.jpg",
  "1e7b7742-1f73-4ba5-9c25-d463e027697e": "demo-mila.webp",
  "f6d71b70-a63f-431b-9e3d-f19cd170f2ff": "demo-simba.jpg", // Milo DEMO
  // Otros existentes
  "1f3c8f13-b674-41ae-b51f-66159adf0073": "demo-nube.webp",
  // 8 nuevos pacientes de demostración (caninos, felinos y conejo)
  "d0000000-0000-4000-8000-000000000001": "demo-rocky.jpg", // Thor (Canino)
  "d0000000-0000-4000-8000-000000000002": "demo-kira.jpg",  // Cleo (Felino - recién registrado)
  "d0000000-0000-4000-8000-000000000003": "demo-toby.webp", // Bimba (Canino)
  "d0000000-0000-4000-8000-000000000004": "demo-simba.jpg", // Loki (Felino)
  "d0000000-0000-4000-8000-000000000005": "demo-bruno.jpg", // Maya (Canino)
  "d0000000-0000-4000-8000-000000000006": "demo-max.webp",  // Koda (Canino)
  "d0000000-0000-4000-8000-000000000007": "demo-nube.webp", // Pelusa (Otro - Conejo)
  "d0000000-0000-4000-8000-000000000008": "demo-mila.webp"  // Tito (Felino)
});

export function applyDemoPatientPortrait(container, patientId) {
  const filename = Object.hasOwn(portraits, patientId) ? portraits[patientId] : null;
  if (!filename || !container) return false;
  const fallback = [...container.childNodes].map(node => node.cloneNode(true));
  const img = container.ownerDocument.createElement('img');
  img.src = '/assets/img/' + filename;
  img.alt = '';
  img.width = 80;
  img.height = 80;
  img.loading = 'lazy';
  img.className = 'pc-demo-patient-photo';
  img.title = 'Retrato ilustrativo generado para datos ficticios de demostración';
  img.addEventListener('error', () => {
    if (img.parentNode === container) container.replaceChildren(...fallback);
  }, { once: true });
  container.replaceChildren(img);
  return true;
}
