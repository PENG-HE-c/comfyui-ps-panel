/*
 * BatchFileRenamer.jsx
 * Renames image files in a folder with sequential numbering,
 * prefix/suffix options, and date stamps.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var dlg = new Window("dialog", "Batch File Renamer");

    var srcPanel = dlg.add("panel", undefined, "Source Folder");
    srcPanel.orientation = "row";
    var srcField = srcPanel.add("edittext", undefined, "");
    srcField.characters = 35;
    var srcBtn = srcPanel.add("button", undefined, "Browse...");

    var namePanel = dlg.add("panel", undefined, "Naming");
    namePanel.orientation = "column";
    namePanel.alignChildren = ["left", "center"];
    var prefixGrp = namePanel.add("group");
    prefixGrp.add("statictext", undefined, "Prefix:");
    var prefixField = prefixGrp.add("edittext", undefined, "IMG_");
    prefixField.characters = 15;
    var suffixGrp = namePanel.add("group");
    suffixGrp.add("statictext", undefined, "Suffix:");
    var suffixField = suffixGrp.add("edittext", undefined, "");
    suffixField.characters = 15;
    var startGrp = namePanel.add("group");
    startGrp.add("statictext", undefined, "Start number:");
    var startField = startGrp.add("edittext", undefined, "1");
    startField.characters = 6;
    var digitsGrp = namePanel.add("group");
    digitsGrp.add("statictext", undefined, "Digits (padding):");
    var digitsField = digitsGrp.add("edittext", undefined, "4");
    digitsField.characters = 4;

    var addDate = namePanel.add("checkbox", undefined, "Add date stamp (YYYYMMDD)");
    addDate.value = false;
    var lowercase = namePanel.add("checkbox", undefined, "Lowercase extension");
    lowercase.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Rename", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };

    if (dlg.show() !== 1) return;

    var sourceDir = new Folder(srcField.text);
    if (!sourceDir.exists) { alert("Folder not found."); return; }

    var prefix = prefixField.text;
    var suffix = suffixField.text;
    var startNum = parseInt(startField.text, 10);
    var digits = parseInt(digitsField.text, 10);
    // parseInt of a blank field is NaN — it would rename files to e.g. "IMG_NaN.jpg".
    if (isNaN(startNum)) { alert("Enter a valid start number."); return; }
    if (isNaN(digits) || digits < 1) digits = 1;
    var useDate = addDate.value;
    var lowerExt = lowercase.value;

    var dateStr = "";
    if (useDate) {
        var d = new Date();
        dateStr = d.getFullYear().toString() +
                  padNum(d.getMonth() + 1, 2) +
                  padNum(d.getDate(), 2) + "_";
    }

    var pattern = /\.(jpe?g|png|tiff?|psd|bmp|gif|webp)$/i;
    var files = sourceDir.getFiles();
    var imageFiles = [];
    for (var i = 0; i < files.length; i++) {
        if (files[i] instanceof File && pattern.test(files[i].name)) {
            imageFiles.push(files[i]);
        }
    }

    imageFiles.sort(function (a, b) { return a.name.localeCompare(b.name); });

    var renamed = 0;
    var skipped = 0;
    for (var j = 0; j < imageFiles.length; j++) {
        var ext = imageFiles[j].name.match(/\.[^.]+$/)[0];
        if (lowerExt) ext = ext.toLowerCase();
        var newName = prefix + dateStr + padNum(startNum + j, digits) + suffix + ext;
        if (imageFiles[j].rename(newName)) renamed++;
        else skipped++;
    }

    alert("Renamed " + renamed + " of " + imageFiles.length + " files, " + skipped + " skipped due to name conflicts.");

    function padNum(n, len) {
        var s = n.toString();
        while (s.length < len) s = "0" + s;
        return s;
    }
})();
