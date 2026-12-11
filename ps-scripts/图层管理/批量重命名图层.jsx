/*
 * BulkRenameLayers.jsx
 * Renames layers with various patterns: sequential, prefix/suffix,
 * find-and-replace, or based on layer properties.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Bulk Rename Layers");

    var modePanel = dlg.add("panel", undefined, "Rename Mode");
    modePanel.orientation = "column";
    modePanel.alignChildren = ["left", "center"];
    var modeDropdown = modePanel.add("dropdownlist", undefined, [
        "Add Prefix",
        "Add Suffix",
        "Sequential Numbering",
        "Find and Replace",
        "Remove Special Characters"
    ]);
    modeDropdown.selection = 0;

    var optPanel = dlg.add("panel", undefined, "Settings");
    optPanel.orientation = "column";
    optPanel.alignChildren = ["left", "center"];

    var textGrp = optPanel.add("group");
    textGrp.add("statictext", undefined, "Text / Prefix:");
    var textField = textGrp.add("edittext", undefined, "Layer_");
    textField.characters = 25;

    var replaceGrp = optPanel.add("group");
    replaceGrp.add("statictext", undefined, "Replace with:");
    var replaceField = replaceGrp.add("edittext", undefined, "");
    replaceField.characters = 25;
    replaceGrp.visible = false;

    var seqGrp = optPanel.add("group");
    seqGrp.add("statictext", undefined, "Start number:");
    var startField = seqGrp.add("edittext", undefined, "1");
    startField.characters = 6;
    seqGrp.add("statictext", undefined, "Padding:");
    var padField = seqGrp.add("edittext", undefined, "3");
    padField.characters = 4;

    var scopePanel = dlg.add("panel", undefined, "Scope");
    scopePanel.orientation = "column";
    scopePanel.alignChildren = ["left", "center"];
    var scopeAll = scopePanel.add("radiobutton", undefined, "All layers");
    var scopeVisible = scopePanel.add("radiobutton", undefined, "Visible layers only");
    var scopeSelected = scopePanel.add("radiobutton", undefined, "Selected/Active layer and siblings");
    scopeAll.value = true;

    var includeGroups = scopePanel.add("checkbox", undefined, "Include group names");
    includeGroups.value = true;

    modeDropdown.onChange = function () {
        var idx = modeDropdown.selection.index;
        replaceGrp.visible = (idx === 3);
        seqGrp.visible = (idx === 2);
        if (idx === 0) textGrp.children[0].text = "Prefix:";
        else if (idx === 1) textGrp.children[0].text = "Suffix:";
        else if (idx === 3) textGrp.children[0].text = "Find:";
        else textGrp.children[0].text = "Base name:";
    };

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Rename", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var mode = modeDropdown.selection.index;
    var text = textField.text;
    var replaceText = replaceField.text;
    var startNum = parseInt(startField.text, 10) || 1;
    var padding = parseInt(padField.text, 10) || 3;
    var scope = scopeAll.value ? "all" : (scopeVisible.value ? "visible" : "selected");
    var doGroups = includeGroups.value;

    var layers = collectLayers(doc, scope, doGroups);
    var counter = startNum;
    var renamed = 0;
    var skippedBg = 0;

    for (var i = 0; i < layers.length; i++) {
        var layer = layers[i];

        // Renaming a Background layer throws, so skip it.
        var isBg = false;
        try { isBg = (layer.typename === "ArtLayer" && layer.isBackgroundLayer); } catch (eBg) {}
        if (isBg) { skippedBg++; continue; }

        var oldName = layer.name;
        var newName = oldName;

        switch (mode) {
            case 0: // Add Prefix
                newName = text + oldName;
                break;
            case 1: // Add Suffix
                newName = oldName + text;
                break;
            case 2: // Sequential
                newName = text + padNumber(counter, padding);
                counter++;
                break;
            case 3: // Find and Replace
                if (text.length > 0) newName = oldName.split(text).join(replaceText);
                break;
            case 4: // Remove Special Characters
                newName = oldName.replace(/[^a-zA-Z0-9_ -]/g, "");
                if (!newName) newName = "Layer_" + padNumber(i + 1, 3);
                break;
        }

        if (newName !== oldName) {
            layer.name = newName;
            renamed++;
        }
    }

    var msg = "Renamed " + renamed + " layers.";
    if (skippedBg > 0) msg += "\n" + skippedBg + " background layer(s) skipped.";
    alert(msg);

    function collectLayers(container, scope, includeGroups) {
        var result = [];
        if (scope === "selected") {
            // Active layer and its siblings only (non-recursive).
            var parent = doc.activeLayer.parent;
            for (var i = 0; i < parent.layers.length; i++) {
                var lyr = parent.layers[i];
                if (lyr.typename === "LayerSet") {
                    if (includeGroups) result.push(lyr);
                } else {
                    result.push(lyr);
                }
            }
            return result;
        }
        gatherLayers(container, result, scope, includeGroups);
        return result;
    }

    function gatherLayers(container, result, scope, includeGroups) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (scope === "visible" && !lyr.visible) continue;

            if (lyr.typename === "LayerSet") {
                if (includeGroups) result.push(lyr);
                gatherLayers(lyr, result, scope, includeGroups);
            } else {
                result.push(lyr);
            }
        }
    }

    function padNumber(num, len) {
        var s = num.toString();
        while (s.length < len) s = "0" + s;
        return s;
    }
})();
