/*
 * CloseAllDocuments.jsx
 * Closes all open documents with options to save, discard, or prompt.
 * Faster than closing documents one by one.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No documents open."); return; }

    var count = app.documents.length;

    var dlg = new Window("dialog", "Close All Documents");
    dlg.add("statictext", undefined, "Open documents: " + count);

    var optPanel = dlg.add("panel", undefined, "Action");
    var saveAll = optPanel.add("radiobutton", undefined, "Save all and close");
    var discardAll = optPanel.add("radiobutton", undefined, "Discard changes and close");
    var promptEach = optPanel.add("radiobutton", undefined, "Prompt for each unsaved document");
    discardAll.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Close All", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var saveOption;
    if (saveAll.value) saveOption = SaveOptions.SAVECHANGES;
    else if (discardAll.value) saveOption = SaveOptions.DONOTSAVECHANGES;
    else saveOption = SaveOptions.PROMPTTOSAVECHANGES;

    var closed = 0;
    while (app.documents.length > 0) {
        var d = app.activeDocument;
        var before = app.documents.length;
        try {
            d.close(saveOption);
        } catch (e) {
            // e.g. SAVECHANGES on a never-saved document throws. Stop rather than
            // loop forever; never force-discard the user's unsaved work.
            alert("Stopped: '" + d.name + "' could not be closed (" + e.message + ").\n" +
                  "Closed " + closed + " document(s).");
            return;
        }
        if (app.documents.length >= before) {
            // Close was cancelled (PROMPTTOSAVECHANGES + Cancel) — bail to avoid an infinite loop.
            alert("Closing cancelled.\nClosed " + closed + " document(s).");
            return;
        }
        closed++;
    }

    alert("Closed " + closed + " documents.");
})();
