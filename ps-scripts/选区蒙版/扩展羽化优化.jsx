/*
 * ExpandFeatherRefine.jsx
 * All-in-one selection modification tool: expand, contract, feather,
 * smooth, border, and grow operations.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var _savedRU = app.preferences.rulerUnits;

    // Check for selection
    try {
        var bounds = doc.selection.bounds;
    } catch (e) {
        alert("No active selection. Make a selection first.");
        return;
    }

    var dlg = new Window("dialog", "Modify Selection");

    var modPanel = dlg.add("panel", undefined, "Modifications (applied in order)");
    modPanel.orientation = "column";
    modPanel.alignChildren = ["left", "center"];

    var expandGrp = modPanel.add("group");
    var expandChk = expandGrp.add("checkbox", undefined, "Expand:");
    var expandField = expandGrp.add("edittext", undefined, "5");
    expandField.characters = 5;
    expandGrp.add("statictext", undefined, "px");

    var contractGrp = modPanel.add("group");
    var contractChk = contractGrp.add("checkbox", undefined, "Contract:");
    var contractField = contractGrp.add("edittext", undefined, "5");
    contractField.characters = 5;
    contractGrp.add("statictext", undefined, "px");

    var featherGrp = modPanel.add("group");
    var featherChk = featherGrp.add("checkbox", undefined, "Feather:");
    var featherField = featherGrp.add("edittext", undefined, "3");
    featherField.characters = 5;
    featherGrp.add("statictext", undefined, "px");

    var smoothGrp = modPanel.add("group");
    var smoothChk = smoothGrp.add("checkbox", undefined, "Smooth:");
    var smoothField = smoothGrp.add("edittext", undefined, "5");
    smoothField.characters = 5;
    smoothGrp.add("statictext", undefined, "px radius");

    var borderGrp = modPanel.add("group");
    var borderChk = borderGrp.add("checkbox", undefined, "Border:");
    var borderField = borderGrp.add("edittext", undefined, "3");
    borderField.characters = 5;
    borderGrp.add("statictext", undefined, "px");

    var growChk = modPanel.add("checkbox", undefined, "Grow (similar adjacent pixels)");
    var similarChk = modPanel.add("checkbox", undefined, "Similar (non-adjacent similar pixels)");
    var invertChk = modPanel.add("checkbox", undefined, "Invert selection");

    var tolGrp = modPanel.add("group");
    tolGrp.add("statictext", undefined, "Grow/Similar tolerance:");
    var tolField = tolGrp.add("edittext", undefined, "32");
    tolField.characters = 5;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Apply", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    app.preferences.rulerUnits = Units.PIXELS;
    try {
        // Validate every checked field up front so a bad later field cannot
        // leave the selection half-modified.
        var expandVal = 0, contractVal = 0, featherVal = 0, smoothVal = 0, borderVal = 0, tolVal = 0;
        if (expandChk.value) {
            expandVal = parseInt(expandField.text, 10);
            if (isNaN(expandVal) || expandVal < 0) { alert("Please enter a valid Expand value (0 or greater)."); return; }
        }
        if (contractChk.value) {
            contractVal = parseInt(contractField.text, 10);
            if (isNaN(contractVal) || contractVal < 0) { alert("Please enter a valid Contract value (0 or greater)."); return; }
        }
        if (featherChk.value) {
            featherVal = parseInt(featherField.text, 10);
            if (isNaN(featherVal) || featherVal < 0) { alert("Please enter a valid Feather value (0 or greater)."); return; }
        }
        if (smoothChk.value) {
            smoothVal = parseInt(smoothField.text, 10);
            if (isNaN(smoothVal) || smoothVal < 0) { alert("Please enter a valid Smooth value (0 or greater)."); return; }
        }
        if (borderChk.value) {
            borderVal = parseInt(borderField.text, 10);
            if (isNaN(borderVal) || borderVal < 1) { alert("Please enter a valid Border value (1 or greater)."); return; }
        }
        if (growChk.value || similarChk.value) {
            tolVal = parseInt(tolField.text, 10);
            if (isNaN(tolVal) || tolVal < 0) { alert("Please enter a valid Grow/Similar tolerance value (0 or greater)."); return; }
        }

        // Apply in the order the dialog lists: Expand, Contract, Feather, Smooth, Border.
        if (expandChk.value) {
            doc.selection.expand(UnitValue(expandVal, "px"));
        }
        if (contractChk.value) {
            doc.selection.contract(UnitValue(contractVal, "px"));
        }
        if (featherChk.value) {
            doc.selection.feather(featherVal);
        }
        if (smoothChk.value) {
            doc.selection.smooth(smoothVal);
        }
        if (borderChk.value) {
            doc.selection.selectBorder(UnitValue(borderVal, "px"));
        }
        if (growChk.value) {
            doc.selection.grow(tolVal, true);
        }
        if (similarChk.value) {
            doc.selection.similar(tolVal, true);
        }
        if (invertChk.value) {
            doc.selection.invert();
        }

        alert("Selection modified successfully.");
    } catch (err) {
        alert("Error modifying selection: " + err.message);
    } finally {
        app.preferences.rulerUnits = _savedRU;
    }
})();
