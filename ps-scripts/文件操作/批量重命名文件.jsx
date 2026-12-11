/*
 * BatchRenameFiles.jsx
 * Renames image files in a folder with customizable patterns.
 * Supports prefix, suffix, sequential numbering, and date stamps.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var dlg = new Window("dialog", "Batch Rename Files");

    var folderPanel = dlg.add("panel", undefined, "Folder");
    folderPanel.orientation = "row";
    folderPanel.alignChildren = ["fill", "center"];
    var folderField = folderPanel.add("edittext", undefined, "");
    folderField.characters = 40;
    var browseBtn = folderPanel.add("button", undefined, "Browse...");

    var optPanel = dlg.add("panel", undefined, "Rename Options");
    optPanel.orientation = "column";
    optPanel.alignChildren = ["left", "center"];

    var prefixGrp = optPanel.add("group");
    prefixGrp.add("statictext", undefined, "Prefix:");
    var prefixField = prefixGrp.add("edittext", undefined, "IMG_");
    prefixField.characters = 20;

    var suffixGrp = optPanel.add("group");
    suffixGrp.add("statictext", undefined, "Suffix:");
    var suffixField = suffixGrp.add("edittext", undefined, "");
    suffixField.characters = 20;

    var startGrp = optPanel.add("group");
    startGrp.add("statictext", undefined, "Start number:");
    var startField = startGrp.add("edittext", undefined, "1");
    startField.characters = 8;

    var digitGrp = optPanel.add("group");
    digitGrp.add("statictext", undefined, "Zero padding:");
    var digitField = digitGrp.add("edittext", undefined, "4");
    digitField.characters = 4;

    var addDate = optPanel.add("checkbox", undefined, "Add date stamp (YYYYMMDD)");
    addDate.value = false;

    var keepExt = optPanel.add("checkbox", undefined, "Preserve original extension");
    keepExt.value = true;

    var previewPanel = dlg.add("panel", undefined, "Preview");
    var previewText = previewPanel.add("statictext", undefined, "Preview: IMG_0001.jpg");
    previewText.characters = 50;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Rename", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    var selectedFolder;
    browseBtn.onClick = function () {
        selectedFolder = Folder.selectDialog("Select folder to rename files in");
        if (selectedFolder) folderField.text = selectedFolder.fsName;
        updatePreview();
    };

    prefixField.onChanging = updatePreview;
    suffixField.onChanging = updatePreview;
    startField.onChanging = updatePreview;
    digitField.onChanging = updatePreview;
    addDate.onClick = updatePreview;
    keepExt.onClick = updatePreview;

    function updatePreview() {
        var prefix = prefixField.text;
        var suffix = suffixField.text;
        var startNum = parseInt(startField.text, 10);
        if (isNaN(startNum) || startNum < 0) startNum = 1;
        var digits = parseInt(digitField.text, 10);
        if (isNaN(digits) || digits < 1) digits = 4;
        var numStr = padNumber(startNum, digits);
        var dateStr = addDate.value ? "_" + getDateStamp() : "";
        var extPreview = keepExt.value ? ".<ext>" : ".jpg";
        previewText.text = "Preview: " + prefix + numStr + dateStr + suffix + extPreview;
    }

    if (dlg.show() !== 1) return;

    selectedFolder = new Folder(folderField.text);
    if (!selectedFolder.exists) { alert("Folder not found."); return; }

    var prefix = prefixField.text;
    var suffix = suffixField.text;
    var startNum = parseInt(startField.text, 10);
    if (isNaN(startNum) || startNum < 0) startNum = 1;
    var digits = parseInt(digitField.text, 10);
    if (isNaN(digits) || digits < 1) digits = 4;
    var useDate = addDate.value;
    var preserveExt = keepExt.value;

    var imagePattern = /\.(jpe?g|png|tiff?|psd|bmp|gif|raw|cr2|nef|arw|dng)$/i;
    var allFiles = selectedFolder.getFiles();
    var imageFiles = [];

    for (var i = 0; i < allFiles.length; i++) {
        if (allFiles[i] instanceof File && imagePattern.test(allFiles[i].name)) {
            imageFiles.push(allFiles[i]);
        }
    }

    imageFiles.sort(function (a, b) {
        return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
    });

    var renamed = 0;
    var skipped = 0;
    for (var j = 0; j < imageFiles.length; j++) {
        var ext;
        if (preserveExt) {
            var m = imageFiles[j].name.match(/\.[^.]+$/);
            ext = m ? m[0] : "";
        } else {
            ext = ".jpg";
        }
        var numStr = padNumber(startNum + j, digits);
        var dateStr = useDate ? "_" + getDateStamp() : "";
        var newName = prefix + numStr + dateStr + suffix + ext;

        if (imageFiles[j].rename(newName)) {
            renamed++;
        } else {
            skipped++;
        }
    }

    alert("Rename complete.\n" + renamed + " files renamed, " + skipped + " skipped due to name conflicts.");

    function padNumber(num, len) {
        var str = num.toString();
        while (str.length < len) str = "0" + str;
        return str;
    }

    function getDateStamp() {
        var d = new Date();
        var yyyy = d.getFullYear();
        var mm = padNumber(d.getMonth() + 1, 2);
        var dd = padNumber(d.getDate(), 2);
        return yyyy + mm + dd;
    }
})();
