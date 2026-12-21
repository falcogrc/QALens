const QALens = (() => {
  const groups = {
    levels: "Уровни логов", methods: "HTTP-методы", status: "HTTP-статусы",
    exceptions: "Исключения", timing: "Время выполнения", ids: "UUID и идентификаторы",
    tests: "Результаты тестов", sql: "SQL"
  };
  const defaults = {
    enabled: true, disabled: [], warn: 1000, slow: 5000,
    allow: [], deny: [], custom: []
  };
  const words = {
    levels: {
      fatal: "FATAL|CRITICAL|CRIT", error: "ERROR|ERR", warn: "WARN|WARNING",
      info: "INFO", debug: "DEBUG", trace: "TRACE", success: "SUCCESS"
    },
    tests: {
      success: "PASSED WITH WARNINGS|PASSED", error: "FAILED|FAILURE",
      warn: "SKIPPED|XFAIL", fatal: "FLAKY", debug: "RUNNING"
    },
    methods: {success:"GET", debug:"POST|HEAD|OPTIONS", warn:"PUT", fatal:"PATCH", error:"DELETE"},
    sql: {sql:"SELECT|FROM|WHERE|JOIN|INSERT|UPDATE|DELETE|ROLLBACK|COMMIT|GROUP BY|ORDER BY|HAVING|LIMIT|VALUES|ALTER TABLE|CREATE TABLE|DROP TABLE"}
  };
  function customPattern({pattern, regex}) {
    if (!pattern.trim()) throw Error("Введите слово или выражение");
    const source = regex ? pattern : pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(source, "giu");
  }
  function idColor(value) {
    let hash = 0;
    for (const ch of value.toLowerCase()) hash = Math.imul(hash, 31) + ch.charCodeAt(0) | 0;
    return "id" + (hash & 15);
  }
  function compile(settings) {
    const rules = [];
    const on = key => !settings.disabled.includes(key);
    function add(group, re, color, capture = 0) {
      rules.push({group, re, color, capture});
    }
    settings.custom.forEach((rule, i) => add("custom", customPattern(rule), "custom" + i));
    if (on("ids")) {
      add("ids", /\b(?:trace|request|correlation)(?:[._-]|[ \t]+)?id(?:\\*["'])?\s*[:=]\s*(?:\\*["'])?([\w-]+(?:\.[\w-]+)*)/gi, idColor, 1);
      add("ids", /\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, idColor);
    }
    if (on("exceptions")) {
      add("exceptions", /\b(?:[A-Z_$][\w$]*(?:Exception|Error)|Exception|Traceback)\b/g, "error");
      add("exceptions", /\b(?:Caused by:|connection (?:reset|refused)\b|deadlock\b)/gi, "error");
    }
    if (on("status")) {
      const status = code => ["", "trace", "success", "debug", "warn", "error"][code[0]];
      add("status", /\b(?:HTTP(?:\/\d(?:\.\d)?)?["']?|(?:http[._-]?)?(?:response[._-]?)?status(?:[._ -]?code)?["']?|response[._-]?code["']?)[ \t:=]+["']?([1-5]\d\d)\b/gi, status, 1);
      add("status", /\b([1-5]\d\d)(?= (?:OK|Created|No Content|Moved Permanently|Found|Not Modified|Bad Request|Unauthorized|Forbidden|Not Found|Unprocessable Entity|Too Many Requests|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b)/gi, status, 1);
    }
    if (on("timing")) {
      add("timing", /\b\d+(?:[.,]\d+)?[ \t]*(?:ms|msec|s|sec|µs|us)\b/gi, value => {
        const ms = parseFloat(value.replace(",", ".")) *
          (/m(?:s|sec)$/i.test(value) ? 1 : /[µu]s$/i.test(value) ? 0.001 : 1000);
        return ms >= settings.slow ? "error" : ms >= settings.warn ? "warn" : "success";
      });
    }
    for (const [group, entries] of Object.entries(words)) {
      if (!on(group)) continue;
      const colors = new Map();
      for (const [color, list] of Object.entries(entries)) {
        for (const word of list.split("|")) colors.set(word, color);
      }
      const flags = group === "levels" ? "giu" : "gu";
      const alternatives = [...colors.keys()].map(word => {
        if (word === "TRACE") return "TRACE(?!(?:[.-]|[ \\t]+)id\\b)";
        if (word !== "DELETE") return word;
        return group === "sql" ? "DELETE(?=\\s+FROM\\b)" : "DELETE(?!\\s+FROM\\b)";
      });
      const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}_])`, flags);
      add(group, re, word => colors.get(word.toUpperCase()));
    }
    return rules;
  }
  return {groups, defaults, compile, customPattern};
})();
