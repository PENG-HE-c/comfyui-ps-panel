/*
 * DuplicateAndFlatten.jsx
 * Creates a flattened duplicate of the current document.
 * Quick way to get a flat copy without affecting the original.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var baseName = doc.name.replace(/\.[^.]+$/, "");

    var flatDoc = doc.duplicate(baseName + " (flat copy)");
    flatDoc.flatten();

    alert("Flattened copy created: " + flatDoc.name);
})();
