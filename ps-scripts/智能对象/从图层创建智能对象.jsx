/*
 * CreateSmartObjectFromLayers.jsx
 * Converts selected layers or groups into a Smart Object.
 * Uses Action Manager for the conversion.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Create Smart Object from Layers");

    var modePanel = dlg.add("panel", undefined, "Convert");
    modePanel.orientation = "column";
    modePanel.alignChildren = ["left", "center"];
    var activeRadio = modePanel.add("radiobutton", undefined, "Active layer/group only");
    var visibleRadio = modePanel.add("radiobutton", undefined, "All visible layers");
    var allRadio = modePanel.add("radiobutton", undefined, "All layers (entire document)");
    activeRadio.value = true;

    var nameGrp = dlg.add("group");
    nameGrp.add("statictext", undefined, "Smart Object name:");
    var nameField = nameGrp.add("edittext", undefined, "Smart Object");
    nameField.characters = 25;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Convert", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var soName = nameField.text;

    try {
        if (activeRadio.value) {
            // Convert active layer to smart object
            convertToSmartObject();
            doc.activeLayer.name = soName;
        } else if (visibleRadio.value) {
            // Select all visible layers and convert them directly. We deliberately
            // avoid mergeVisibleLayers()/flatten() here: those collapse the layers
            // into one before conversion, so the resulting Smart Object would no
            // longer contain its individual component layers. newPlacedLayer
            // converts whatever layers are currently selected, keeping them intact
            // inside the Smart Object.
            if (!selectLayers(true)) {
                alert("No visible layers to convert.");
                return;
            }
            convertToSmartObject();
            doc.activeLayer.name = soName;
        } else {
            // All layers: select every layer in the document and convert directly,
            // again avoiding flatten() so the component layers are preserved inside
            // the Smart Object.
            if (!selectLayers(false)) {
                alert("No layers to convert.");
                return;
            }
            convertToSmartObject();
            doc.activeLayer.name = soName;
        }

        alert("Smart Object created: " + soName);
    } catch (e) {
        alert("Error creating Smart Object: " + e.message + "\nLine: " + e.line);
    }

    // Select layers via Action Manager. When visibleOnly is true, only currently
    // visible top-level layers are selected; otherwise all top-level layers are
    // selected. Returns true if at least one layer was selected.
    // NOTE: This selects top-level layers/groups (groups are converted whole,
    // preserving their contents). Returns false when nothing matches so the
    // caller can warn instead of throwing.
    function selectLayers(visibleOnly) {
        // Select by layer ID, not name: putName resolves to the FIRST layer with
        // that name anywhere in the stack, so duplicate names select the wrong
        // layer (or the same one twice) and the Smart Object silently drops layers.
        var ids = [];
        for (var li = 0; li < doc.layers.length; li++) {
            var L = doc.layers[li];
            if (!visibleOnly || L.visible) ids.push(L.id);
        }
        if (ids.length === 0) return false;

        // Select the first layer, then add the rest to the selection.
        for (var ni = 0; ni < ids.length; ni++) {
            var ref = new ActionReference();
            ref.putIdentifier(app.stringIDToTypeID("layer"), ids[ni]);
            var sel = new ActionDescriptor();
            sel.putReference(app.stringIDToTypeID("null"), ref);
            if (ni > 0) {
                sel.putEnumerated(
                    app.stringIDToTypeID("selectionModifier"),
                    app.stringIDToTypeID("selectionModifierType"),
                    app.stringIDToTypeID("addToSelection")
                );
            }
            sel.putBoolean(app.stringIDToTypeID("makeVisible"), false);
            app.executeAction(app.stringIDToTypeID("select"), sel, DialogModes.NO);
        }
        return true;
    }

    function convertToSmartObject() {
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putEnumerated(
            app.stringIDToTypeID("layer"),
            app.stringIDToTypeID("ordinal"),
            app.stringIDToTypeID("targetEnum")
        );
        desc.putReference(app.stringIDToTypeID("null"), ref);
        app.executeAction(app.stringIDToTypeID("newPlacedLayer"), desc, DialogModes.NO);
    }
})();
