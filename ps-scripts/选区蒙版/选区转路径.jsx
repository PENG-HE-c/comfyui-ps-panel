/*
 * MarchingAntsToPath.jsx
 * Converts the current selection to a work path with configurable tolerance.
 * Also supports saving as a named clipping path.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    try {
        var bounds = doc.selection.bounds;
    } catch (e) {
        alert("No active selection.");
        return;
    }

    var dlg = new Window("dialog", "Selection to Path");

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.orientation = "column";
    optPanel.alignChildren = ["left", "center"];

    var tolGrp = optPanel.add("group");
    tolGrp.add("statictext", undefined, "Tolerance (0.5-10.0):");
    var tolField = tolGrp.add("edittext", undefined, "2.0");
    tolField.characters = 6;
    optPanel.add("statictext", undefined, "   Lower = more precise, higher = smoother");

    var nameGrp = optPanel.add("group");
    nameGrp.add("statictext", undefined, "Path name:");
    var nameField = nameGrp.add("edittext", undefined, "Selection Path");
    nameField.characters = 20;

    var clipChk = optPanel.add("checkbox", undefined, "Set as clipping path");
    clipChk.value = false;

    var flatGrp = optPanel.add("group");
    flatGrp.add("statictext", undefined, "Clipping flatness:");
    var flatField = flatGrp.add("edittext", undefined, "");
    flatField.characters = 6;
    flatGrp.add("statictext", undefined, "(blank = device default)");

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Convert", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var tolerance = parseFloat(tolField.text);
    var pathName = nameField.text.replace(/^\s+|\s+$/g, "");
    var makeClipping = clipChk.value;
    var flatness = flatField.text ? parseFloat(flatField.text) : undefined;

    if (isNaN(tolerance) || tolerance < 0.5 || tolerance > 10) {
        alert("Tolerance must be between 0.5 and 10.0.");
        return;
    }
    if (pathName === "") {
        alert("Please enter a path name.");
        return;
    }
    if (makeClipping && flatness !== undefined && (isNaN(flatness) || flatness < 0.2 || flatness > 100)) {
        alert("Clipping flatness must be between 0.2 and 100, or leave it blank for the device default.");
        return;
    }

    // Avoid creating a duplicate: a saved path with this name already exists,
    // which would later confuse the clipping-path step (it targets by name).
    for (var existIdx = 0; existIdx < doc.pathItems.length; existIdx++) {
        if (doc.pathItems[existIdx].name === pathName) {
            alert("A path named \"" + pathName + "\" already exists.\nPlease choose a different name.");
            return;
        }
    }

    // Create work path from selection
    doc.selection.makeWorkPath(tolerance);

    // Rename the work path
    var renamed = false;
    try {
        // Save as named path by renaming the work path
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putProperty(app.charIDToTypeID("Path"), app.charIDToTypeID("WrPt"));
        desc.putReference(app.charIDToTypeID("null"), ref);
        var nameDesc = new ActionDescriptor();
        nameDesc.putString(app.charIDToTypeID("Nm  "), pathName);
        desc.putObject(app.charIDToTypeID("T   "), app.charIDToTypeID("Path"), nameDesc);
        app.executeAction(app.charIDToTypeID("Rnm "), desc, DialogModes.NO);
        renamed = true;
    } catch (renameErr) {
        // Work path rename may fail, but the path still exists as the work path
    }

    // Find the resulting path: by name if renamed, otherwise the work path itself.
    var targetPath = null;
    for (var i = 0; i < doc.pathItems.length; i++) {
        if (renamed) {
            if (doc.pathItems[i].name === pathName) { targetPath = doc.pathItems[i]; break; }
        } else if (doc.pathItems[i].kind === PathKind.WORKPATH) {
            targetPath = doc.pathItems[i];
            break;
        }
    }
    var finalPathName = targetPath ? targetPath.name : pathName;

    // Set as clipping path
    var clipOk = false;
    if (makeClipping && targetPath) {
        try {
            if (flatness !== undefined) {
                targetPath.makeClippingPath(flatness);
            } else {
                targetPath.makeClippingPath();
            }
            clipOk = true;
        } catch (clipErr) {
            // Clipping path may not work on all path types
        }
    }

    doc.selection.deselect();
    alert("Path created: " + finalPathName + "\nTolerance: " + tolerance +
          (makeClipping ? (clipOk ? "\nSet as clipping path." : "\nClipping path step failed.") : ""));
})();
