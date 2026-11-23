
import dns from "node:dns";
import "dotenv/config";

import express from "express";
import cors from "cors";
import { MongoClient, ObjectId } from "mongodb";

// MongoDB DNS resolution
dns.setServers(["8.8.8.8", "8.8.4.4"]);

const app = express();
const PORT = process.env.PORT || 5000;

app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:3000",
    credentials: true,
  })
);

app.use(express.json());

// Check MongoDB URI
const mongoURI = process.env.MONGODB_URI;

if (!mongoURI) {
  throw new Error("MONGODB_URI is missing. Check your backend .env file.");
}

const client = new MongoClient(mongoURI);

// Collections
let db;
let usersCollection;
let tuitionsCollection;
let applicationsCollection;
let paymentsCollection;

// Helpers
const isValidId = (id) =>
  typeof id === "string" &&
  id.length > 0 &&
  (ObjectId.isValid(id) && String(new ObjectId(id)) === id);

const getObjectId = (id) => new ObjectId(id);

const getUser = async (userId) => {
  if (!userId || !usersCollection) return null;

  const conditions = [{ id: String(userId) }, { _id: String(userId) }];

  if (isValidId(String(userId))) {
    conditions.push({ _id: getObjectId(String(userId)) });
  }

  return usersCollection.findOne({ $or: conditions });
};

const getDocumentById = async (collection, id) => {
  if (!isValidId(String(id))) return null;
  return collection.findOne({ _id: getObjectId(String(id)) });
};

const getErrorMessage = (error) =>
  error instanceof Error ? error.message : "Something went wrong";

// Home route
app.get("/", (req, res) => {
  res.send("MentorLagde Server is Running!");
});

// =====================================
// USERS
// =====================================

// Get all users
// Development endpoint: protect this with admin session authentication before production.
app.get("/users", async (req, res) => {
  try {
    const users = await usersCollection
      .find({})
      .project({
        password: 0,
        passwordHash: 0,
        hashedPassword: 0,
      })
      .toArray();

    res.send(users);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Get single user
app.get("/users/:id", async (req, res) => {
  try {
    const user = await getUser(req.params.id);

    if (!user) {
      return res.status(404).send({ message: "User not found" });
    }

    delete user.password;
    delete user.passwordHash;
    delete user.hashedPassword;

    res.send(user);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// =====================================
// TUITION
// =====================================

// Get approved tuitions
app.get("/tuitions", async (req, res) => {
  try {
    const tuitions = await tuitionsCollection
      .find({ status: "approved" })
      .sort({ createdAt: -1 })
      .toArray();

    res.send(tuitions);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Admin: get all tuitions
// Development endpoint: protect with a real admin session before production.
app.get("/admin/tuitions", async (req, res) => {
  try {
    const tuitions = await tuitionsCollection
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    res.send(tuitions);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Get tuitions by tutor
app.get("/tuitions/tutor/:tutorId", async (req, res) => {
  try {
    const tuitions = await tuitionsCollection
      .find({ tutorId: req.params.tutorId })
      .sort({ createdAt: -1 })
      .toArray();

    res.send(tuitions);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Get single tuition
app.get("/tuitions/:id", async (req, res) => {
  try {
    const tuition = await getDocumentById(
      tuitionsCollection,
      req.params.id
    );

    if (!tuition) {
      return res.status(404).send({ message: "Tuition not found" });
    }

    res.send(tuition);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Create tuition
app.post("/tuitions", async (req, res) => {
  try {
    const {
      title,
      subject,
      className,
      salary,
      location,
      description,
      tutorId,
    } = req.body;

    if (
      !title ||
      !subject ||
      !className ||
      !salary ||
      !location ||
      !description ||
      !tutorId
    ) {
      return res.status(400).send({
        message: "Please provide all required tuition information",
      });
    }

    const tutor = await getUser(tutorId);

    if (!tutor || tutor.role !== "tutor") {
      return res.status(403).send({
        message: "Only tutors can post tuition",
      });
    }

    const newTuition = {
      title,
      subject,
      className,
      salary: Number(salary),
      location,
      description,
      tutorId: String(tutorId),
      tutorName: tutor.name || "",
      status: "pending",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await tuitionsCollection.insertOne(newTuition);

    res.status(201).send({
      message: "Tuition posted successfully. Waiting for admin approval.",
      insertedId: result.insertedId,
    });
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Update tuition
app.patch("/tuitions/:id", async (req, res) => {
  try {
    const { tutorId, ...updates } = req.body;

    if (!tutorId) {
      return res.status(400).send({ message: "tutorId is required" });
    }

    const tuition = await getDocumentById(
      tuitionsCollection,
      req.params.id
    );

    if (!tuition) {
      return res.status(404).send({ message: "Tuition not found" });
    }

    if (String(tuition.tutorId) !== String(tutorId)) {
      return res.status(403).send({
        message: "You cannot update this tuition",
      });
    }

    const allowedFields = [
      "title",
      "subject",
      "className",
      "salary",
      "location",
      "description",
    ];

    const safeUpdates = {};

    for (const field of allowedFields) {
      if (updates[field] !== undefined) {
        safeUpdates[field] =
          field === "salary" ? Number(updates[field]) : updates[field];
      }
    }

    safeUpdates.updatedAt = new Date();

    await tuitionsCollection.updateOne(
      { _id: getObjectId(req.params.id) },
      { $set: safeUpdates }
    );

    res.send({ message: "Tuition updated successfully" });
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Delete tuition
app.delete("/tuitions/:id", async (req, res) => {
  try {
    const { tutorId } = req.body;

    if (!tutorId) {
      return res.status(400).send({ message: "tutorId is required" });
    }

    const tuition = await getDocumentById(
      tuitionsCollection,
      req.params.id
    );

    if (!tuition) {
      return res.status(404).send({ message: "Tuition not found" });
    }

    if (String(tuition.tutorId) !== String(tutorId)) {
      return res.status(403).send({
        message: "You cannot delete this tuition",
      });
    }

    await tuitionsCollection.deleteOne({
      _id: getObjectId(req.params.id),
    });

    res.send({ message: "Tuition deleted successfully" });
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Admin: approve or reject tuition
app.patch("/admin/tuitions/:id/status", async (req, res) => {
  try {
    const { adminId, status } = req.body;

    if (!adminId || !["approved", "rejected"].includes(status)) {
      return res.status(400).send({
        message: "Valid adminId and status are required",
      });
    }

    const admin = await getUser(adminId);

    if (!admin || admin.role !== "admin") {
      return res.status(403).send({
        message: "Admin access required",
      });
    }

    const tuition = await getDocumentById(
      tuitionsCollection,
      req.params.id
    );

    if (!tuition) {
      return res.status(404).send({ message: "Tuition not found" });
    }

    await tuitionsCollection.updateOne(
      { _id: getObjectId(req.params.id) },
      {
        $set: {
          status,
          updatedAt: new Date(),
        },
      }
    );

    res.send({ message: `Tuition ${status} successfully` });
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// =====================================
// APPLICATIONS
// =====================================

// Apply for tuition
app.post("/applications", async (req, res) => {
  try {
    const { tuitionId, studentId, message } = req.body;

    if (!tuitionId || !studentId) {
      return res.status(400).send({
        message: "tuitionId and studentId are required",
      });
    }

    const student = await getUser(studentId);

    if (!student || student.role !== "student") {
      return res.status(403).send({
        message: "Only students can apply",
      });
    }

    const tuition = await getDocumentById(
      tuitionsCollection,
      tuitionId
    );

    if (!tuition || tuition.status !== "approved") {
      return res.status(404).send({
        message: "Approved tuition not found",
      });
    }

    const existingApplication = await applicationsCollection.findOne({
      tuitionId: String(tuitionId),
      studentId: String(studentId),
    });

    if (existingApplication) {
      return res.status(409).send({
        message: "You have already applied for this tuition",
      });
    }

    const application = {
      tuitionId: String(tuitionId),
      studentId: String(studentId),
      tutorId: String(tuition.tutorId),
      studentName: student.name || "",
      tuitionTitle: tuition.title,
      message: message || "",
      status: "pending",
      paymentStatus: "unpaid",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await applicationsCollection.insertOne(application);

    res.status(201).send({
      message: "Application submitted successfully",
      insertedId: result.insertedId,
    });
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Get applications by student
app.get("/applications/student/:studentId", async (req, res) => {
  try {
    const applications = await applicationsCollection
      .find({ studentId: req.params.studentId })
      .sort({ createdAt: -1 })
      .toArray();

    res.send(applications);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Get applications by tutor
app.get("/applications/tutor/:tutorId", async (req, res) => {
  try {
    const applications = await applicationsCollection
      .find({ tutorId: req.params.tutorId })
      .sort({ createdAt: -1 })
      .toArray();

    res.send(applications);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Admin: get all applications
app.get("/admin/applications", async (req, res) => {
  try {
    const applications = await applicationsCollection
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    res.send(applications);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Tutor: accept or reject application
app.patch("/applications/:id/status", async (req, res) => {
  try {
    const { tutorId, status } = req.body;

    if (!tutorId || !["accepted", "rejected"].includes(status)) {
      return res.status(400).send({
        message: "Valid tutorId and status are required",
      });
    }

    const application = await getDocumentById(
      applicationsCollection,
      req.params.id
    );

    if (!application) {
      return res.status(404).send({
        message: "Application not found",
      });
    }

    if (String(application.tutorId) !== String(tutorId)) {
      return res.status(403).send({
        message: "You cannot update this application",
      });
    }

    await applicationsCollection.updateOne(
      { _id: getObjectId(req.params.id) },
      {
        $set: {
          status,
          updatedAt: new Date(),
        },
      }
    );

    res.send({ message: `Application ${status} successfully` });
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// =====================================
// PAYMENTS
// =====================================

// Record payment
// This only records a pending payment. It does NOT verify a gateway payment.
app.post("/payments/record", async (req, res) => {
  try {
    const {
      applicationId,
      studentId,
      amount,
      transactionId,
      method,
    } = req.body;

    if (!applicationId || !studentId || !amount) {
      return res.status(400).send({
        message: "applicationId, studentId and amount are required",
      });
    }

    const application = await getDocumentById(
      applicationsCollection,
      applicationId
    );

    if (!application) {
      return res.status(404).send({
        message: "Application not found",
      });
    }

    if (String(application.studentId) !== String(studentId)) {
      return res.status(403).send({
        message: "You cannot pay for this application",
      });
    }

    const payment = {
      applicationId: String(applicationId),
      studentId: String(studentId),
      amount: Number(amount),
      transactionId: transactionId || "",
      method: method || "",
      status: "pending",
      createdAt: new Date(),
    };

    const result = await paymentsCollection.insertOne(payment);

    res.status(201).send({
      message: "Payment record created. Payment verification is still required.",
      insertedId: result.insertedId,
    });
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Get payments by student
app.get("/payments/student/:studentId", async (req, res) => {
  try {
    const payments = await paymentsCollection
      .find({ studentId: req.params.studentId })
      .sort({ createdAt: -1 })
      .toArray();

    res.send(payments);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// Admin: get all payments
app.get("/admin/payments", async (req, res) => {
  try {
    const payments = await paymentsCollection
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    res.send(payments);
  } catch (error) {
    res.status(500).send({ message: getErrorMessage(error) });
  }
});

// =====================================
// SERVER START
// =====================================

async function startServer() {
  try {
    await client.connect();

    db = client.db(process.env.DB_NAME || "MentorLagde");

    // Set USER_COLLECTION in .env to match your actual Better Auth user collection.
    usersCollection = db.collection(
      process.env.USER_COLLECTION || "users"
    );

    tuitionsCollection = db.collection("tuitions");
    applicationsCollection = db.collection("applications");
    paymentsCollection = db.collection("payments");

    console.log("MongoDB connected successfully");
    console.log("Database:", db.databaseName);
    console.log("User collection:", process.env.USER_COLLECTION || "users");

    // Assign admin role to the registered account matching ADMIN_EMAIL.
    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();

    if (adminEmail) {
      const adminResult = await usersCollection.updateOne(
        { email: adminEmail },
        {
          $set: {
            role: "admin",
            updatedAt: new Date(),
          },
        }
      );

      if (adminResult.matchedCount > 0) {
        console.log("Admin role assigned successfully!");
      } else {
        console.log(
          "Admin account not found. Register this email first:",
          adminEmail
        );
      }
    } else {
      console.log("ADMIN_EMAIL is not configured in .env");
    }

    app.listen(PORT, () => {
      console.log(`MentorLagde server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup error:", error);
    process.exit(1);
  }
}

startServer();
 

