/*
 * FindReplaceText.jsx
 * Searches all text layers for a string and replaces it.
 * Supports case-sensitive matching and optional hidden-layer inclusion.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Find & Replace Text");

    var searchPanel = dlg.add("panel", undefined, "Search");
    searchPanel.orientation = "column";
    searchPanel.alignChildren = ["fill", "center"];
    var findGrp = searchPanel.add("group");
    findGrp.add("statictext", undefined, "Find:");
    var findField = findGrp.add("edittext", undefined, "");
    findField.characters = 30;
    var replGrp = searchPanel.add("group");
    replGrp.add("statictext", undefined, "Replace:");
    var replField = replGrp.add("edittext", undefined, "");
    replField.characters = 30;

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.alignChildren = ["left", "center"];
    var caseSens = optPanel.add("checkbox", undefined, "Case sensitive");
    caseSens.value = false;
    var includeHidden = optPanel.add("checkbox", undefined, "Include hidden layers");
    includeHidden.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Replace All", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var searchStr = findField.text;
    var replaceStr = replField.text;
    var matchCase = caseSens.value;
    var doHidden = includeHidden.value;

    if (!searchStr) { alert("Please enter search text."); return; }

    var textLayers = [];
    findTextLayers(doc, textLayers, doHidden);

    var replacements = 0;
    var layersModified = 0;
    var skipped = 0;

    for (var i = 0; i < textLayers.length; i++) {
        var layer = textLayers[i];
        // A locked (or otherwise uneditable) text layer throws on write;
        // skip it and keep processing the rest.
        try {
            var original = layer.textItem.contents;
            var modified;

            if (matchCase) {
                modified = original.split(searchStr).join(replaceStr);
            } else {
                modified = caseInsensitiveReplace(original, searchStr, replaceStr);
            }

            if (modified !== original) {
                var count = countOccurrences(original, searchStr, matchCase);
                layer.textItem.contents = modified;
                replacements += count;
                layersModified++;
            }
        } catch (err) {
            skipped++;
        }
    }

    var summary = "Replaced " + replacements + " occurrences across " + layersModified + " layers.\n" +
                  "Total text layers scanned: " + textLayers.length;
    if (skipped > 0) summary += "\nSkipped (locked/uneditable): " + skipped;
    alert(summary);

    function findTextLayers(container, result, includeHidden) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (!includeHidden && !lyr.visible) continue;

            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.TEXT) {
                result.push(lyr);
            } else if (lyr.typename === "LayerSet") {
                findTextLayers(lyr, result, includeHidden);
            }
        }
    }

    function caseInsensitiveReplace(str, find, replace) {
        var result = "";
        var lowerStr = str.toLowerCase();
        var lowerFind = find.toLowerCase();
        var pos = 0;

        while (true) {
            var idx = lowerStr.indexOf(lowerFind, pos);
            if (idx === -1) {
                result += str.substring(pos);
                break;
            }
            result += str.substring(pos, idx) + replace;
            pos = idx + find.length;
        }
        return result;
    }

    function countOccurrences(str, find, caseSensitive) {
        var searchIn = caseSensitive ? str : str.toLowerCase();
        var searchFor = caseSensitive ? find : find.toLowerCase();
        var count = 0;
        var pos = 0;
        while ((pos = searchIn.indexOf(searchFor, pos)) !== -1) {
            count++;
            pos += searchFor.length;
        }
        return count;
    }
})();
