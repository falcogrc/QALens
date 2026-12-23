const QALens = (() => {
  const groups = {
    levels: "Уровни логов", methods: "HTTP-методы", status: "HTTP-статусы",
    exceptions: "Исключения", timing: "Время выполнения", ids: "UUID и идентификаторы",
    tests: "Результаты тестов", sql: "SQL",
    network: "URL, Email, IP и порты", exchange: "Request и Response"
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
  // IANA HTTP status registry, historical names and common proxy responses.
  // Each alternative belongs to one code: "500 OK" alone is not a status.
  const reasons = {
    100:"Continue", 101:"Switching Protocols", 102:"Processing", 103:"Early Hints",
    104:"Upload Resumption Supported",
    200:"OK", 201:"Created", 202:"Accepted", 203:"Non-Authoritative Information",
    204:"No Content", 205:"Reset Content", 206:"Partial Content", 207:"Multi-Status",
    208:"Already Reported", 226:"IM Used",
    300:"Multiple Choices", 301:"Moved Permanently", 302:"Found|Moved Temporarily",
    303:"See Other", 304:"Not Modified", 305:"Use Proxy", 306:"Switch Proxy",
    307:"Temporary Redirect", 308:"Permanent Redirect",
    400:"Bad Request", 401:"Unauthorized", 402:"Payment Required", 403:"Forbidden",
    404:"Not Found", 405:"Method Not Allowed", 406:"Not Acceptable",
    407:"Proxy Authentication Required", 408:"Request Timeout|Request Time-out",
    409:"Conflict", 410:"Gone", 411:"Length Required", 412:"Precondition Failed",
    413:"Content Too Large|Payload Too Large|Request Entity Too Large",
    414:"URI Too Long|Request-URI Too Long|Request-URI Too Large",
    415:"Unsupported Media Type", 416:"Range Not Satisfiable|Requested Range Not Satisfiable",
    417:"Expectation Failed", 418:"I'm a teapot|I’m a teapot", 421:"Misdirected Request",
    422:"Unprocessable Content|Unprocessable Entity", 423:"Locked", 424:"Failed Dependency",
    425:"Too Early", 426:"Upgrade Required", 428:"Precondition Required",
    429:"Too Many Requests", 431:"Request Header Fields Too Large", 451:"Unavailable For Legal Reasons",
    500:"Internal Server Error", 501:"Not Implemented", 502:"Bad Gateway",
    503:"Service Unavailable|Service Temporarily Unavailable", 504:"Gateway Timeout|Gateway Time-out",
    505:"HTTP Version Not Supported", 506:"Variant Also Negotiates", 507:"Insufficient Storage",
    508:"Loop Detected", 510:"Not Extended", 511:"Network Authentication Required",
    // nginx
    444:"No Response|Connection Closed Without Response", 494:"Request Header Too Large",
    495:"SSL Certificate Error", 496:"SSL Certificate Required|No Certificate",
    497:"HTTP Request Sent to HTTPS Port|The Plain HTTP Request Was Sent to HTTPS Port",
    499:"Client Closed Request",
    // Cloudflare
    520:"Web Server Returned an Unknown Error|Web Server Returns an Unknown Error",
    521:"Web Server Is Down", 522:"Connection Timed Out", 523:"Origin Is Unreachable",
    524:"A Timeout Occurred", 525:"SSL Handshake Failed", 526:"Invalid SSL Certificate"
  };
  const phrases = Object.entries(reasons).map(([code,names]) => `${code} (?:${names})`).join("|");
  const statusPhrase = new RegExp(`\\b(?:${phrases.replaceAll(" ", "[ \\t\\u00a0]+")})\\b`, "gi");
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
    if (on("network")) {
      // Consume paired brackets (IPv6, ids[]) but stop at the log delimiter in [URL][ERROR].
      add("network", /\bhttps?:\/\/(?:\[[\da-f:.]+\]|[\p{L}\p{N}_-])(?:[^\s<>"'`\\[\]]|\[[^\s<>"'`\\[\]]*\])*(?<![.,;:!?)}])/giu, "url");
      add("network", /(?<![\w.+%-])[\w.%+-]{1,64}@(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}\b/gi, "email");
      const octet = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
      const ipv4 = `(?<![\\w.])(?:${octet}\\.){3}${octet}(?!\\w|\\.\\d)`;
      add("network", new RegExp(ipv4, "g"), "ip");
      // Use the browser's address parser to reject timestamps and malformed IPv6.
      const ipv6 = "(?<![\\w:])[a-f\\d]{0,4}:[a-f\\d]{0,4}:[a-f\\d:.]{0,43}(?![\\w:])";
      const validIPv6 = value => URL.canParse(`http://[${value}]/`);
      add("network", new RegExp(ipv6, "gi"), value => validIPv6(value) ? "ip" : null);
      const port = value => Number(value) <= 65535 ? "port" : null;
      add("network", new RegExp(`(?:${ipv4}|\\blocalhost):([0-9]{1,5})(?!\\w|\\.\\d)`, "gi"), port, 1);
      add("network", new RegExp(`\\[(${ipv6})\\]:(\\d{1,5})(?!\\w|\\.\\d)`, "gi"),
        (value,match) => validIPv6(match[1]) ? port(value) : null, 2);
      add("network", /\bport["']?[ \t]*[:=][ \t]*["']?(\d{1,5})(?!\w|\.\d)/gi, port, 1);
    }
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
      // Prefer the full phrase; the context rule uses the same start offset.
      add("status", statusPhrase, status);
      add("status", /\b(?:HTTP(?:\/\d(?:\.\d)?)?["']?|(?:http[._-]?)?(?:response[._-]?)?status(?:[._ -]?code)?["']?|response[._-]?code["']?)[ \t:=]+["']?([1-5]\d\d)\b/gi, status, 1);
    }
    if (on("exchange")) {
      add("exchange", /(?<![\p{L}\p{N}_])(?:request|response)(?:Body|Headers)?(?![\p{L}\p{N}_]|[.-](?:id|code|status)\b|[ \t]+id\b)/giu,
        value => value.toLowerCase().startsWith("request") ? "request" : "response");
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
