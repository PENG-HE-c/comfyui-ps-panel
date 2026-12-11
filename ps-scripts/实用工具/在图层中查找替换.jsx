/*
 * FindReplaceInLayers.jsx
 * Searches layer names and renames them using find/replace.
 * Useful for organizing complex PSD files.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Find & Replace in Layer Names");

    var findGrp = dlg.add("group");
    findGrp.add("statictext", undefined, "Find:");
    var findField = findGrp.add("edittext", undefined, "");
    findField.characters = 25;

    var replGrp = dlg.add("group");
    replGrp.add("statictext", undefined, "Replace:");
    var replField = replGrp.add("edittext", undefined, "");
    replField.characters = 25;

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.alignChildren = ["left", "center"];
    var caseChk = optPanel.add("checkbox", undefined, "Case sensitive");
    caseChk.value = false;
    var wholeChk = optPanel.add("checkbox", undefined, "Whole name only (not partial)");
    wholeChk.value = false;
    var groupChk = optPanel.add("checkbox", undefined, "Include group names");
    groupChk.value = true;

    var addPanel = dlg.add("panel", undefined, "Bulk Operations");
    addPanel.alignChildren = ["left", "center"];
    var addPrefixChk = addPanel.add("checkbox", undefined, "Add prefix to all:");
    var addPrefixField = addPanel.add("edittext", undefined, "");
    addPrefixField.characters = 15;
    var addSuffixChk = addPanel.add("checkbox", undefined, "Add suffix to all:");
    var addSuffixField = addPanel.add("edittext", undefined, "");
    addSuffixField.characters = 15;
    var numberChk = addPanel.add("checkbox", undefined, "Add sequential numbers");
    numberChk.value = false;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Apply", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var findStr = findField.text;
    var replStr = replField.text;
    var caseSensitive = caseChk.value;
    var wholeOnly = wholeChk.value;
    var includeGroups = groupChk.value;
    var addPrefix = addPrefixChk.value ? addPrefixField.text : "";
    var addSuffix = addSuffixChk.value ? addSuffixField.text : "";
    var addNumbers = numberChk.value;

    var counter = { n: 1 };
    var changed = renameInContainer(doc, findStr, replStr, caseSensitive, wholeOnly, includeGroups, addPrefix, addSuffix, addNumbers, counter);

    alert("Modified " + changed + " layer names.");

    function renameInContainer(container, find, repl, caseSens, whole, groups, prefix, suffix, numbers, ctr) {
        var count = 0;
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            var isGroup = (lyr.typename === "LayerSet");

            if (isGroup && !groups) {
                count += renameInContainer(lyr, find, repl, caseSens, whole, groups, prefix, suffix, numbers, ctr);
                continue;
            }

            // Background layers can't be renamed — skip BEFORE composing the new name
            // so sequential numbering doesn't leave gaps. Only check isBackgroundLayer
            // on ArtLayers (reading it on a LayerSet can throw); groups are never
            // background layers, and a Background layer is never a group, so no
            // recursion is skipped here.
            var isBg = false;
            try { isBg = (lyr.typename === "ArtLayer" && lyr.isBackgroundLayer); } catch (eBg) {}
            if (isBg) continue;

            var newName = lyr.name;

            // Find/Replace
            if (find.length > 0) {
                if (whole) {
                    var match = caseSens ? (newName === find) : (newName.toLowerCase() === find.toLowerCase());
                    if (match) newName = repl;
                } else {
                    if (caseSens) {
                        newName = newName.split(find).join(repl);
                    } else {
                        var regex = new RegExp(escapeRegex(find), "gi");
                        newName = newName.replace(regex, repl);
                    }
                }
            }

            // Compose so the prefix leads and the number follows it (prefix + number + name),
            // matching the "add prefix to all" intent.
            if (numbers) {
                newName = padNum(ctr.n, 3) + "_" + newName;
                ctr.n++;
            }
            if (prefix) newName = prefix + newName;
            if (suffix) newName = newName + suffix;

            if (newName !== lyr.name) {
                lyr.name = newName;
                count++;
            }

            if (isGroup) {
                count += renameInContainer(lyr, find, repl, caseSens, whole, groups, prefix, suffix, numbers, ctr);
            }
        }
        return count;
    }

    function escapeRegex(str) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function padNum(n, len) {
        var s = n.toString();
        while (s.length < len) s = "0" + s;
        return s;
    }
})();
