/**
 * Runs in Canvadocs viewer frames. Canvadocs converts slides, documents, and
 * spreadsheets to PDF for its viewer, and every viewing session can hand that
 * PDF out at a plain URL. When the page marks a frame with #kc-native (the
 * fragment survives Canvas's redirect here), go straight to that PDF so the
 * browser's own viewer shows it.
 */
const session = /^\/1\/sessions\/([^/]+)\/view$/.exec(location.pathname)?.[1];
if (session && location.hash === "#kc-native") location.replace(`/1/sessions/${session}/file/file.pdf`);
