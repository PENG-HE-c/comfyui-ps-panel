/*
 * BatchMetadataInjector.jsx
 * Adds copyright, author, and description metadata to all images in a folder.
 * Uses the Document.info properties for IPTC/XMP metadata.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedDialogMode = app.displayDialogs;

    try {
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Metadata Injector");

        var folderPanel = dlg.add("panel", undefined, "Source Folder");
        folderPanel.orientation = "row";
        var folderField = folderPanel.add("edittext", undefined, "");
        folderField.characters = 40;
        var browseBtn = folderPanel.add("button", undefined, "Browse...");

        var metaPanel = dlg.add("panel", undefined, "Metadata");
        metaPanel.orientation = "column";
        metaPanel.alignChildren = ["fill", "center"];

        var authorGrp = metaPanel.add("group");
        authorGrp.add("statictext", undefined, "Author:");
        var authorField = authorGrp.add("edittext", undefined, "");
        authorField.characters = 30;

        var copyrightGrp = metaPanel.add("group");
        copyrightGrp.add("statictext", undefined, "Copyright:");
        var copyrightField = copyrightGrp.add("edittext", undefined, "\u00A9 " + new Date().getFullYear() + " ");
        copyrightField.characters = 30;

        var titleGrp = metaPanel.add("group");
        titleGrp.add("statictext", undefined, "Title:");
        var titleField = titleGrp.add("edittext", undefined, "");
        titleField.characters = 30;

        var descGrp = metaPanel.add("group");
        descGrp.add("statictext", undefined, "Description:");
        var descField = descGrp.add("edittext", undefined, "", { multiline: true });
        descField.characters = 30;
        descField.preferredSize = [300, 60];

        var keywordsGrp = metaPanel.add("group");
        keywordsGrp.add("statictext", undefined, "Keywords:");
        var keywordsField = keywordsGrp.add("edittext", undefined, "");
        keywordsField.characters = 30;
        metaPanel.add("statictext", undefined, "    (comma-separated)");

        var urlGrp = metaPanel.add("group");
        urlGrp.add("statictext", undefined, "Website:");
        var urlField = urlGrp.add("edittext", undefined, "");
        urlField.characters = 30;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.alignChildren = ["left", "center"];
        var overwriteChk = optPanel.add("checkbox", undefined, "Overwrite existing metadata");
        overwriteChk.value = false;
        var saveInPlace = optPanel.add("checkbox", undefined, "Save files in place (overwrites originals)");
        saveInPlace.value = false;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        browseBtn.onClick = function () {
            var f = Folder.selectDialog("Select folder");
            if (f) folderField.text = f.fsName;
        };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(folderField.text);
        if (!sourceDir.exists) { alert("Folder not found."); return; }

        var metaAuthor = authorField.text;
        var metaCopyright = copyrightField.text;
        var metaTitle = titleField.text;
        var metaDesc = descField.text;
        var metaKeywords = keywordsField.text;
        var metaUrl = urlField.text;
        var shouldOverwrite = overwriteChk.value;
        var saveOriginal = saveInPlace.value;

        var keywordArray = [];
        if (metaKeywords) {
            var parts = metaKeywords.split(",");
            for (var k = 0; k < parts.length; k++) {
                var trimmed = parts[k].replace(/^\s+|\s+$/g, "");
                if (trimmed) keywordArray.push(trimmed);
            }
        }

        var files = getImages(sourceDir);
        var processed = 0;
        var errors = 0;

        // When not saving in place, write copies to a subfolder so originals are untouched.
        var outDir = null;
        if (!saveOriginal) {
            outDir = new Folder(sourceDir.fsName + "/with_metadata");
            if (!outDir.exists && !outDir.create()) { alert("Could not create output folder:\n" + outDir.fsName); return; }
        }

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);
                var info = doc.info;

                if (metaAuthor && (shouldOverwrite || !info.author)) info.author = metaAuthor;
                if (metaCopyright && (shouldOverwrite || !info.copyrightNotice)) {
                    info.copyrightNotice = metaCopyright;
                    info.copyrighted = CopyrightedType.COPYRIGHTEDWORK;
                }
                if (metaTitle && (shouldOverwrite || !info.title)) info.title = metaTitle;
                if (metaDesc && (shouldOverwrite || !info.caption)) info.caption = metaDesc;
                if (metaUrl && (shouldOverwrite || !info.ownerUrl)) info.ownerUrl = metaUrl;

                if (keywordArray.length > 0) {
                    if (shouldOverwrite) {
                        info.keywords = keywordArray;
                    } else {
                        var existing = info.keywords || [];
                        for (var j = 0; j < keywordArray.length; j++) {
                            var found = false;
                            for (var m = 0; m < existing.length; m++) {
                                if (existing[m].toLowerCase() === keywordArray[j].toLowerCase()) {
                                    found = true;
                                    break;
                                }
                            }
                            if (!found) existing.push(keywordArray[j]);
                        }
                        info.keywords = existing;
                    }
                }

                if (saveOriginal) {
                    doc.save(); // overwrite the original in place
                } else {
                    saveTaggedCopy(doc, files[i], outDir); // write a copy, leave the original untouched
                }
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processed++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Metadata applied to " + processed + " files." +
              (errors > 0 ? "\n" + errors + " failed." : "") +
              (outDir ? "\nSaved copies to: " + outDir.fsName : "\n(Originals overwritten in place.)"));

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.displayDialogs = savedDialogMode;
    }

    function saveTaggedCopy(doc, srcFile, outDir) {
        var base = srcFile.name.replace(/\.[^.]+$/, "");
        var m = srcFile.name.match(/\.[^.]+$/);
        var ext = m ? m[0].toLowerCase() : ".jpg";
        var outFile, opts;
        if (ext === ".png") {
            outFile = new File(outDir.fsName + "/" + base + ".png");
            opts = new PNGSaveOptions();
        } else if (ext === ".tif" || ext === ".tiff") {
            outFile = new File(outDir.fsName + "/" + base + ".tif");
            opts = new TiffSaveOptions();
            opts.imageCompression = TIFFEncoding.TIFFLZW;
            opts.embedColorProfile = true;
        } else if (ext === ".psd") {
            outFile = new File(outDir.fsName + "/" + base + ".psd");
            opts = new PhotoshopSaveOptions();
        } else {
            outFile = new File(outDir.fsName + "/" + base + ".jpg");
            opts = new JPEGSaveOptions();
            opts.quality = 12;
            opts.embedColorProfile = true;
        }
        doc.saveAs(outFile, opts, true);
    }

    function getImages(folder) {
        var items = folder.getFiles();
        var result = [];
        var pattern = /\.(jpe?g|png|tiff?|psd)$/i;
        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof File && pattern.test(items[i].name)) result.push(items[i]);
        }
        return result;
    }
})();
