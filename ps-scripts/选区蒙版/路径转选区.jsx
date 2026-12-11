/*
 * PathToSelectionConverter.jsx
 * Converts paths to selections with configurable feathering.
 * Can also convert selections to paths.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var _savedRU = app.preferences.rulerUnits;

    var dlg = new Window("dialog", "Path \u2194 Selection Converter");

    var dirPanel = dlg.add("panel", undefined, "Direction");
    dirPanel.orientation = "column";
    dirPanel.alignChildren = ["left", "center"];
    var pathToSel = dirPanel.add("radiobutton", undefined, "Path \u2192 Selection");
    var selToPath = dirPanel.add("radiobutton", undefined, "Selection \u2192 Path");
    pathToSel.value = true;

    var pathPanel = dlg.add("panel", undefined, "Path Selection");
    pathPanel.orientation = "column";
    pathPanel.alignChildren = ["left", "center"];

    var pathNames = [];
    for (var p = 0; p < doc.pathItems.length; p++) {
        pathNames.push(doc.pathItems[p].name);
    }
    if (pathNames.length === 0) pathNames.push("(no paths in document)");

    pathPanel.add("statictext", undefined, "Select path:");
    var pathDrop = pathPanel.add("dropdownlist", undefined, pathNames);
    pathDrop.selection = 0;

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.orientation = "column";
    optPanel.alignChildren = ["left", "center"];

    var featherGrp = optPanel.add("group");
    featherGrp.add("statictext", undefined, "Feather (px):");
    var featherField = featherGrp.add("edittext", undefined, "0");
    featherField.characters = 6;

    var antiAlias = optPanel.add("checkbox", undefined, "Anti-aliased");
    antiAlias.value = true;

    var opGrp = optPanel.add("group");
    opGrp.add("statictext", undefined, "Operation:");
    var opDrop = opGrp.add("dropdownlist", undefined, [
        "New Selection", "Add to Selection",
        "Subtract from Selection", "Intersect with Selection"
    ]);
    opDrop.selection = 0;

    var toleranceGrp = optPanel.add("group");
    toleranceGrp.add("statictext", undefined, "Tolerance (Selection\u2192Path):");
    var toleranceField = toleranceGrp.add("edittext", undefined, "2.0");
    toleranceField.characters = 6;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Convert", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    app.preferences.rulerUnits = Units.PIXELS;
    try {
    var feather = parseFloat(featherField.text);
    var useAntiAlias = antiAlias.value;
    var operations = [SelectionType.REPLACE, SelectionType.EXTEND, SelectionType.DIMINISH, SelectionType.INTERSECT];
    var operation = operations[opDrop.selection.index];
    var tolerance = parseFloat(toleranceField.text);

    if (pathToSel.value) {
        // Path to Selection
        if (doc.pathItems.length === 0) { alert("No paths in document."); return; }
        if (isNaN(feather) || feather < 0) { alert("Please enter a valid feather value (0 or greater)."); return; }
        // Add/Subtract/Intersect require an existing base selection to combine with.
        if (operation !== SelectionType.REPLACE) {
            var hasBaseSelection = true;
            try {
                var _b = doc.selection.bounds;
            } catch (eNoSel) {
                hasBaseSelection = false;
            }
            if (!hasBaseSelection) {
                alert("Add/Subtract/Intersect requires an existing selection to combine with.\nMake a selection first, or choose \"New Selection\".");
                return;
            }
        }
        var selectedPath = doc.pathItems[pathDrop.selection.index];
        selectedPath.makeSelection(feather, useAntiAlias, operation);
        alert("Selection created from path: " + selectedPath.name);
    } else {
        // Selection to Path
        // makeWorkPath tolerance is documented as 0.5-10.
        if (isNaN(tolerance) || tolerance < 0.5 || tolerance > 10) { alert("Tolerance must be between 0.5 and 10.0."); return; }
        // Check for an active selection first, so a later throw is not misreported as "no selection".
        var hasSelection = true;
        try {
            var bounds = doc.selection.bounds;
        } catch (eNoSel) {
            hasSelection = false;
        }
        if (!hasSelection) {
            alert("No active selection found. Please make a selection first.");
            return;
        }
        try {
            doc.selection.makeWorkPath(tolerance);
            alert("Work path created from selection.\nTolerance: " + tolerance);
        } catch (e) {
            alert("Error creating work path: " + e.message);
        }
    }
    } finally {
        app.preferences.rulerUnits = _savedRU;
    }
})();
