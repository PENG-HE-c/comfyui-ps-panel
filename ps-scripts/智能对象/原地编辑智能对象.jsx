/*
 * EditSmartObjectInPlace.jsx
 * Opens a Smart Object's contents for editing and provides
 * a reminder workflow for saving back to the parent.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var activeLayer = doc.activeLayer;

    if (activeLayer.typename !== "ArtLayer" || activeLayer.kind !== LayerKind.SMARTOBJECT) {
        // Find smart objects and let user pick
        var smartLayers = [];
        findSmartObjects(doc, smartLayers);

        if (smartLayers.length === 0) { alert("No Smart Objects found."); return; }

        var dlg = new Window("dialog", "Edit Smart Object");
        dlg.add("statictext", undefined, "Select a Smart Object to edit:");
        var soDrop = dlg.add("dropdownlist", undefined, []);
        for (var i = 0; i < smartLayers.length; i++) {
            soDrop.add("item", smartLayers[i].name);
        }
        soDrop.selection = 0;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Edit", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;
        doc.activeLayer = smartLayers[soDrop.selection.index];
    }

    // Store the parent document reference before opening the SO contents
    // (opening the contents makes a new document the active document).
    var parent = app.activeDocument;

    // Open Smart Object contents via Action Manager
    var desc = new ActionDescriptor();
    var ref = new ActionReference();
    ref.putEnumerated(
        app.stringIDToTypeID("layer"),
        app.stringIDToTypeID("ordinal"),
        app.stringIDToTypeID("targetEnum")
    );
    desc.putReference(app.stringIDToTypeID("null"), ref);
    try {
        app.executeAction(app.stringIDToTypeID("placedLayerEditContents"), desc, DialogModes.NO);
    } catch (e) {
        alert("Could not open Smart Object contents for editing.\n\n" +
              "This can happen if the layer is a linked Smart Object whose source " +
              "file is missing, or if it is not an editable Smart Object.\n\n" +
              "Details: " + e.message);
        // Make sure the parent document is still the active one.
        try { app.activeDocument = parent; } catch (eAct) {}
        return;
    }

    alert("Smart Object contents opened for editing.\n\n" +
          "When finished:\n" +
          "1. Make your changes\n" +
          "2. Save (Ctrl/Cmd+S)\n" +
          "3. Close this document\n" +
          "4. Changes will update in the parent document");

    function findSmartObjects(container, result) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.SMARTOBJECT) {
                result.push(lyr);
            } else if (lyr.typename === "LayerSet") {
                findSmartObjects(lyr, result);
            }
        }
    }
})();
