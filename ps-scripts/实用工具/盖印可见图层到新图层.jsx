/*
 * StampVisibleToNewLayer.jsx
 * Creates a merged copy of all visible layers as a new layer.
 * Equivalent to Ctrl+Alt+Shift+E but scriptable with naming.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    // Prompt for layer name
    var name = "Merged Visible";
    var dlg = new Window("dialog", "Stamp Visible");
    var nameGrp = dlg.add("group");
    nameGrp.add("statictext", undefined, "Layer name:");
    var nameField = nameGrp.add("edittext", undefined, name);
    nameField.characters = 25;

    var posPanel = dlg.add("panel", undefined, "Position");
    var topRadio = posPanel.add("radiobutton", undefined, "Top of layer stack");
    var aboveRadio = posPanel.add("radiobutton", undefined, "Above active layer");
    topRadio.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Stamp", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    name = nameField.text;
    var placeAbove = aboveRadio.value;
    var refLayer = doc.activeLayer; // for "Above active layer" placement

    try {
        // Stamp Visible = copy a MERGED snapshot of all visible layers, then paste
        // it as a new layer. This is non-destructive: it does NOT merge the stack
        // (unlike executeAction("mergeVisible"), which flattens the visible layers).
        doc.selection.selectAll();
        // true = copy merged (composite of all visible layers); this overwrites the
        // user's clipboard. Copy Merged is unavailable on single-layer documents,
        // where plain Copy of the only layer is the same composite.
        try { doc.selection.copy(true); } catch (eCm) { doc.selection.copy(); }
        doc.selection.deselect();

        doc.paste(); // creates a new layer containing the merged pixels (now active)
        var stamp = doc.activeLayer;
        stamp.name = name;

        // Position the stamped layer
        if (placeAbove) {
            try { stamp.move(refLayer, ElementPlacement.PLACEBEFORE); } catch (ePos) { /* leave at top */ }
        } else {
            stamp.move(doc, ElementPlacement.PLACEATBEGINNING); // top of stack
        }

        alert("Stamped visible layers to: " + name +
              "\nNote: the clipboard was used for the merge copy.");
    } catch (e) {
        alert("Could not stamp visible layers: " + e.message);
    }
})();
