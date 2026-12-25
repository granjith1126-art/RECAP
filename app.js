const ui = document.getElementById("ui");
addEventListener("message", async (e) => {
  if (e.source !== ui.contentWindow) return;
  if (e.data.theme) return void (document.body.style.background = ui.style.background = e.data.theme === "light" ? "#f3f5fa" : "#06080f");
  const { seq, path, body } = e.data;
  const reply = (data) => ui.contentWindow.postMessage({ seq, ...data }, "*");
  try {
    const answer = await chrome.runtime.sendMessage({ op: "api", path, body });
    if (!answer) throw Error("Recap is waking up, try again");
    if (answer.error) throw Error(answer.error);
    let result = answer.result;
    if (path.startsWith("/api/shot")) result = await (await fetch(result)).blob();
    reply({ result });
  } catch (error) {
    reply({ error: String(error.message || error) });
  }
});
