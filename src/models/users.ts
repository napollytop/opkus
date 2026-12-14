import mongoose, { Schema, model, models } from "mongoose";

export interface Users {
  Id: number;
  Name: string;
  Email: string;
  Password: string;
  Role: "owner" | "cashier";
  Created_at?: Date | string;
  Updated_at?: Date | string;
}

const schema = new Schema<Users>(
  {
    Id: { type: Number, required: true, unique: true },
    Name: { type: String, required: true },
    Email: { type: String, required: true },
    Password: { type: String, required: true, select: false },
    Role: {
      type: String,
      enum: ["owner", "cashier"],
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

export const UserModel = models.Users || model<Users>("Users", schema);
