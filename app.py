from flask import Flask, render_template
from navigation_api import nav_bp

app = Flask(__name__)
app.register_blueprint(nav_bp)


@app.route("/")
def home():
    return render_template("index.html")


if __name__ == "__main__":
    app.run(debug=True)
