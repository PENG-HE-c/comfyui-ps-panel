/*
 * ImportTextFromCSV.jsx
 * Imports text from a CSV file and updates matching text layers.
 * Matches by layer name. Great for localization workflows.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Import Text from CSV");
    dlg.add("statictext", undefined, "CSV format: LayerName, NewText");
    dlg.add("statictext", undefined, "One layer per row. First row is header (skipped).");

    var fileGrp = dlg.add("group");
    var fileField = fileGrp.add("edittext", undefined, "");
    fileField.characters = 35;
    var browseBtn = fileGrp.add("button", undefined, "Browse...");

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.alignChildren = ["left", "center"];
    var caseSens = optPanel.add("checkbox", undefined, "Case-sensitive name matching");
    caseSens.value = false;
    var createMissing = optPanel.add("checkbox", undefined, "Create layers for unmatched names");
    createMissing.value = false;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Import", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    browseBtn.onClick = function () {
        var f = File.openDialog("Select CSV file", "CSV:*.csv");
        if (f) fileField.text = f.fsName;
    };

    if (dlg.show() !== 1) return;

    var csvFile = new File(fileField.text);
    if (!csvFile.exists) { alert("CSV file not found."); return; }

    var matchCase = caseSens.value;
    var shouldCreate = createMissing.value;

    // Read the whole file so quoted fields containing newlines aren't split across rows.
    // (encoding must be set BEFORE open.)
    csvFile.encoding = "UTF-8";
    csvFile.open("r");
    var content = csvFile.read();
    csvFile.close();
    if (content.length && content.charCodeAt(0) === 0xFEFF) content = content.substring(1); // strip UTF-8 BOM

    var rows = parseCSV(content);
    if (rows.length < 2) { alert("CSV file is empty or has only a header."); return; }

    // Collect text layers
    var textLayers = {};
    buildTextLayerMap(doc, textLayers, matchCase);

    var updated = 0;
    var created = 0;
    var failed = 0;
    var notFound = [];

    // Force POINTS for type units so UnitValue(24,"pt") on new layers is consistent;
    // save and restore the user's preference around the run.
    var savedTypeUnits = app.preferences.typeUnits;
    app.preferences.typeUnits = TypeUnits.POINTS;
    try {

    // Skip header row
    for (var i = 1; i < rows.length; i++) {
        var parts = rows[i];
        if (!parts || parts.length < 2) continue;

        var layerName = parts[0].replace(/^\s+|\s+$/g, "");
        var newText = parts[1].replace(/^\s+|\s+$/g, "");

        var lookupName = matchCase ? layerName : layerName.toLowerCase();

        if (textLayers[lookupName]) {
            // Duplicate layer names map to an array — update every layer that matches.
            var matches = textLayers[lookupName];
            for (var m = 0; m < matches.length; m++) {
                try {
                    matches[m].textItem.contents = newText;
                    updated++;
                } catch (err) {
                    failed++;
                }
            }
        } else if (shouldCreate) {
            // artLayers.add()/kind = TEXT can throw (e.g. Indexed-mode document);
            // record the row as failed instead of aborting the run.
            try {
                var newLayer = doc.artLayers.add();
                newLayer.kind = LayerKind.TEXT;
                newLayer.name = layerName;
                newLayer.textItem.contents = newText;
                newLayer.textItem.size = UnitValue(24, "pt");
                // Place near the document center so created layers aren't stacked
                // invisibly at the origin (0,0).
                newLayer.textItem.position = [
                    UnitValue(doc.width.as("px") / 2, "px"),
                    UnitValue(doc.height.as("px") / 2, "px")
                ];
                created++;
            } catch (createErr) {
                notFound.push(layerName + " (create failed)");
            }
        } else {
            notFound.push(layerName);
        }
    }

    } finally {
        app.preferences.typeUnits = savedTypeUnits;
    }

    var msg = "Import complete.\nUpdated: " + updated + " layers.";
    if (created > 0) msg += "\nCreated: " + created + " new layers.";
    if (failed > 0) msg += "\nFailed to update: " + failed + " layers.";
    if (notFound.length > 0) {
        msg += "\nNot found: " + notFound.length + " layers";
        if (notFound.length <= 10) msg += "\n  " + notFound.join(", ");
    }
    alert(msg);

    function buildTextLayerMap(container, map, caseSensitive) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.TEXT) {
                var key = caseSensitive ? lyr.name : lyr.name.toLowerCase();
                // Duplicate names: keep ALL layers per name, not just the last one.
                if (!map[key]) map[key] = [];
                map[key].push(lyr);
            } else if (lyr.typename === "LayerSet") {
                buildTextLayerMap(lyr, map, caseSensitive);
            }
        }
    }

    // Parse an entire CSV document into rows of fields. Quote-aware: commas and
    // newlines inside double-quoted fields are treated as data; "" is an escaped quote.
    function parseCSV(text) {
        var rows = [];
        var row = [];
        var cur = "";
        var inQuotes = false;
        for (var i = 0; i < text.length; i++) {
            var ch = text.charAt(i);
            if (inQuotes) {
                if (ch === '"') {
                    if (i + 1 < text.length && text.charAt(i + 1) === '"') { cur += '"'; i++; }
                    else { inQuotes = false; }
                } else {
                    cur += ch;
                }
            } else {
                if (ch === '"') {
                    inQuotes = true;
                } else if (ch === ',') {
                    row.push(cur); cur = "";
                } else if (ch === '\n' || ch === '\r') {
                    if (ch === '\r' && i + 1 < text.length && text.charAt(i + 1) === '\n') i++; // CRLF
                    row.push(cur); cur = "";
                    rows.push(row); row = [];
                } else {
                    cur += ch;
                }
            }
        }
        if (cur.length > 0 || row.length > 0) { row.push(cur); rows.push(row); } // trailing record
        return rows;
    }
})();
