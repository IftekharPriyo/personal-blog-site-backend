const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const helmet = require("helmet");

const { requireOriginSecret } = require("./middleware/originSecretMiddleware");

const authRoutes = require("./routes/authRoutes");
const articleRoutes = require("./routes/articleRoutes");
const publicPostRoutes = require("./routes/publicPostRoutes");
const uploadRoutes = require("./routes/uploadRoutes");

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: process.env.FRONTEND_URL || false,
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

// Before the origin check: the Lambda Web Adapter calls it directly to see
// whether the server has started.
app.get("/", (req, res) => {
  res.send("Blog Site Backend!");
});

app.use(requireOriginSecret);

app.use("/api/auth", authRoutes);
app.use("/api/articles", articleRoutes);
app.use("/api/posts", publicPostRoutes);
app.use("/api/uploads", uploadRoutes);

app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ message: "Internal server error" });
});

module.exports = app;
