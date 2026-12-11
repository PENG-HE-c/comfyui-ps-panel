/*
 * FlattenSelectedGroups.jsx
 * Merges specific groups into single layers while preserving others.
 * Groups can be selected by name pattern or manually.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    // Collect all groups
    var allGroups = [];
    collectGroups(doc, allGroups, "");

    if (allGroups.length === 0) { alert("No groups found in document."); return; }

    var dlg = new Window("dialog", "Flatten Selected Groups");

    var listPanel = dlg.add("panel", undefined, "Select Groups to Flatten");
    var groupList = listPanel.add("listbox", [0, 0, 350, 250], [], { multiselect: true });

    for (var i = 0; i < allGroups.length; i++) {
        groupList.add("item", allGroups[i].path + allGroups[i].group.name +
                      " (" + countLayersIn(allGroups[i].group) + " layers)");
    }

    var filterPanel = dlg.add("panel", undefined, "Quick Select");
    filterPanel.orientation = "row";
    var filterField = filterPanel.add("edittext", undefined, "");
    filterField.characters = 20;
    var filterBtn = filterPanel.add("button", undefined, "Select Matching");
    var selectAllBtn = filterPanel.add("button", undefined, "Select All");

    filterBtn.onClick = function () {
        var pattern = filterField.text.toLowerCase();
        for (var j = 0; j < groupList.items.length; j++) {
            groupList.items[j].selected = (groupList.items[j].text.toLowerCase().indexOf(pattern) !== -1);
        }
    };

    selectAllBtn.onClick = function () {
        for (var j = 0; j < groupList.items.length; j++) {
            groupList.items[j].selected = true;
        }
    };

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Flatten", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var selectedIndices = [];
    for (var k = 0; k < groupList.items.length; k++) {
        if (groupList.items[k].selected) selectedIndices.push(k);
    }

    if (selectedIndices.length === 0) { alert("No groups selected."); return; }

    // Merge in reverse order to avoid index issues
    var merged = 0;
    var failed = 0;
    for (var m = selectedIndices.length - 1; m >= 0; m--) {
        try {
            var grp = allGroups[selectedIndices[m]].group;
            grp.merge();
            merged++;
        } catch (err) {
            // Group couldn't be merged (e.g. locked content)
            failed++;
        }
    }

    var msg = "Flattened " + merged + " groups.";
    if (failed > 0) msg += "\n" + failed + " group(s) could not be merged.";
    alert(msg);

    function collectGroups(container, results, pathPrefix) {
        for (var i = 0; i < container.layerSets.length; i++) {
            var grp = container.layerSets[i];
            results.push({ group: grp, path: pathPrefix });
            collectGroups(grp, results, pathPrefix + grp.name + "/");
        }
    }

    function countLayersIn(group) {
        var count = group.artLayers.length;
        for (var i = 0; i < group.layerSets.length; i++) {
            count += countLayersIn(group.layerSets[i]);
        }
        return count;
    }
})();
