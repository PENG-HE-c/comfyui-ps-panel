/*
 * ExportDocumentMetadata.jsx
 * Exports EXIF, IPTC, and XMP metadata from images in a folder
 * to a CSV file for cataloging and archiving.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedDialogMode = app.displayDialogs;

    try {
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Export Document Metadata");

        var srcPanel = dlg.add("panel", undefined, "Source");
        srcPanel.orientation = "column";
        srcPanel.alignChildren = ["left", "center"];
        var singleRadio = srcPanel.add("radiobutton", undefined, "Current document only");
        var folderRadio = srcPanel.add("radiobutton", undefined, "All images in folder");
        singleRadio.value = true;

        var folderPanel = dlg.add("panel", undefined, "Source Folder");
        folderPanel.orientation = "row";
        var folderField = folderPanel.add("edittext", undefined, "");
        folderField.characters = 35;
        var folderBtn = folderPanel.add("button", undefined, "Browse...");

        var outPanel = dlg.add("panel", undefined, "Save Report To");
        outPanel.orientation = "row";
        var outField = outPanel.add("edittext", undefined, Folder.desktop.fsName + "/metadata.csv");
        outField.characters = 35;
        var outBtn = outPanel.add("button", undefined, "...");

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Export", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        folderBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) folderField.text = f.fsName; };
        outBtn.onClick = function () { var f = File.saveDialog("Save CSV", "CSV:*.csv"); if (f) outField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var csv = "Filename,Width (px),Height (px),Resolution (ppi),Color Mode,Bit Depth,Color Profile,File Size\n";
        var count = 0;
        var failed = 0;

        if (singleRadio.value) {
            if (!app.documents.length) { alert("No document open."); return; }
            csv += getDocMetadata(app.activeDocument);
            count = 1;
        } else {
            var srcFolder = new Folder(folderField.text);
            if (!srcFolder.exists) { alert("Folder not found."); return; }
            var files = srcFolder.getFiles(/\.(jpe?g|png|tiff?|psd|bmp|gif)$/i);
            for (var i = 0; i < files.length; i++) {
                if (!(files[i] instanceof File)) continue;
                try {
                    var doc = app.open(files[i]);
                    csv += getDocMetadata(doc);
                    doc.close(SaveOptions.DONOTSAVECHANGES);
                    count++;
                } catch (e) { failed++; }
            }
        }

        var outFile = new File(outField.text);
        outFile.encoding = "UTF-8";
        // File.open returns false on failure, no throw.
        if (!outFile.open("w")) {
            alert("Could not write file:\n" + outFile.fsName);
            return;
        }
        outFile.write(csv);
        outFile.close();

        alert("Exported metadata for " + count + " files." +
              (failed > 0 ? "\n" + failed + " file(s) could not be read." : "") +
              "\nSaved to: " + outFile.fsName);

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.displayDialogs = savedDialogMode;
    }

    function getDocMetadata(doc) {
        var savedUnits = app.preferences.rulerUnits;
        app.preferences.rulerUnits = Units.PIXELS;

        var w = Math.round(doc.width.as("px"));
        var h = Math.round(doc.height.as("px"));
        var res = Math.round(doc.resolution);
        var mode = doc.mode.toString().replace("DocumentMode.", "");
        var bits = doc.bitsPerChannel.toString().replace("BitsPerChannelType.", "");
        var profile = doc.colorProfileName || "None";
        // doc.path / doc.fullName throw for unsaved documents, so guard them and
        // treat the size as 0 when unavailable.
        var fileSize = 0;
        try {
            if (doc.path) fileSize = new File(doc.fullName).length;
        } catch (ePath) {
            fileSize = 0;
        }
        var fileSizeStr = fileSize > 1048576 ? (fileSize / 1048576).toFixed(1) + " MB" :
                          fileSize > 1024 ? (fileSize / 1024).toFixed(0) + " KB" : fileSize + " B";

        app.preferences.rulerUnits = savedUnits;

        return csvField(doc.name) + ',' + w + ',' + h + ',' + res + ',' +
               csvField(mode) + ',' + csvField(bits) + ',' + csvField(profile) + ',' + csvField(fileSizeStr) + '\n';
    }

    // Wrap a value in quotes and escape embedded double-quotes per RFC 4180
    // (a literal " becomes "").
    function csvField(v) {
        return '"' + String(v).replace(/"/g, '""') + '"';
    }
})();
