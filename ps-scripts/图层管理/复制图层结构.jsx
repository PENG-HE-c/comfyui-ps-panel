/*
 * DuplicateLayerStructure.jsx
 * Copies the layer hierarchy from the current document to another open document
 * or creates a new document with the same structure.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }
    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Duplicate Layer Structure");

    var destPanel = dlg.add("panel", undefined, "Destination");
    destPanel.orientation = "column";
    destPanel.alignChildren = ["left", "center"];
    var newDocRadio = destPanel.add("radiobutton", undefined, "Create new document");
    var existingDocRadio = destPanel.add("radiobutton", undefined, "Copy to open document");
    newDocRadio.value = true;

    var docGrp = destPanel.add("group");
    docGrp.add("statictext", undefined, "Target:");
    // Keep a parallel array of document references — resolving the selection by
    // name would be ambiguous when two open documents share a name.
    var openDocs = [];
    var openDocRefs = [];
    for (var d = 0; d < app.documents.length; d++) {
        if (app.documents[d] !== doc) {
            openDocs.push(app.documents[d].name);
            openDocRefs.push(app.documents[d]);
        }
    }
    if (openDocs.length === 0) openDocs.push("(no other documents)");
    var docDrop = docGrp.add("dropdownlist", undefined, openDocs);
    docDrop.selection = 0;
    docGrp.enabled = false;

    newDocRadio.onClick = function () { docGrp.enabled = false; };
    existingDocRadio.onClick = function () { docGrp.enabled = true; };

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.orientation = "column";
    optPanel.alignChildren = ["left", "center"];
    var copyContents = optPanel.add("checkbox", undefined, "Copy layer contents (not just structure)");
    copyContents.value = true;
    var copyEffects = optPanel.add("checkbox", undefined, "Preserve blend modes and opacity");
    copyEffects.value = true;
    // duplicate() always preserves blend mode/opacity, so this option only
    // applies when recreating an empty structure.
    copyContents.onClick = function () { copyEffects.enabled = !copyContents.value; };
    copyEffects.enabled = !copyContents.value;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Duplicate", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    try {

    var targetDoc;
    if (newDocRadio.value) {
        // Match the new document's color mode to the source instead of forcing RGB.
        var newMode = NewDocumentMode.RGB;
        if (doc.mode === DocumentMode.CMYK) newMode = NewDocumentMode.CMYK;
        else if (doc.mode === DocumentMode.GRAYSCALE) newMode = NewDocumentMode.GRAYSCALE;
        else if (doc.mode === DocumentMode.LAB) newMode = NewDocumentMode.LAB;
        targetDoc = app.documents.add(
            doc.width, doc.height, doc.resolution,
            doc.name.replace(/\.[^.]+$/, "") + "_structure",
            newMode, DocumentFill.TRANSPARENT
        );
        // documents.add always creates one starting layer ("Layer 1"); remember it
        // so it can be removed once the real layers are in place.
        var placeholder = targetDoc.artLayers[0];
    } else {
        if (openDocRefs.length > 0) targetDoc = openDocRefs[docDrop.selection.index];
    }

    if (!targetDoc) { alert("Target document not found."); return; }

    var withContents = copyContents.value;
    var withEffects = copyEffects.value;

    app.activeDocument = doc;

    if (withContents) {
        // Duplicate layers directly
        for (var i = doc.layers.length - 1; i >= 0; i--) {
            doc.layers[i].duplicate(targetDoc, ElementPlacement.PLACEATBEGINNING);
        }
    } else {
        // Create empty structure
        app.activeDocument = targetDoc;
        recreateStructure(doc, targetDoc, withEffects);
    }

    // Remove the placeholder layer created with the new document. Only runs in
    // the new-doc branch — an existing target document's own layers are never touched.
    app.activeDocument = targetDoc;
    if (newDocRadio.value) {
        try { if (targetDoc.artLayers.length > 1) placeholder.remove(); } catch (eP) {}
    }

    alert("Layer structure duplicated to: " + targetDoc.name);

    } catch (e) {
        alert("Could not duplicate layer structure: " + e.message);
    }

    function recreateStructure(srcContainer, destContainer, preserveEffects) {
        for (var i = srcContainer.layers.length - 1; i >= 0; i--) {
            var srcLayer = srcContainer.layers[i];

            if (srcLayer.typename === "LayerSet") {
                app.activeDocument = targetDoc;
                var newGroup = destContainer.layerSets.add();
                newGroup.name = srcLayer.name;
                if (preserveEffects) {
                    newGroup.opacity = srcLayer.opacity;
                    newGroup.blendMode = srcLayer.blendMode;
                }
                newGroup.visible = srcLayer.visible;
                recreateStructure(srcLayer, newGroup, preserveEffects);
            } else {
                app.activeDocument = targetDoc;
                var newLayer = destContainer.artLayers.add();
                newLayer.name = srcLayer.name;
                if (preserveEffects) {
                    newLayer.opacity = srcLayer.opacity;
                    newLayer.blendMode = srcLayer.blendMode;
                }
                newLayer.visible = srcLayer.visible;
            }
        }
    }
})();
