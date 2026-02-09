from flask import Flask, request, jsonify
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

@app.get("/health")
def health():
    return {"ok": True}

@app.post("/api/echo")
def echo():
    # Placeholder endpoint if you want to add "run query" or "NL -> SQL" later.
    data = request.get_json(silent=True) or {}
    return jsonify(data)

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5050, debug=True)
